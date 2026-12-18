import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BRIDGE_EVENT, signEventFromPhrase, typedSignEvent, withdrawSignEvent, type BridgeEvent, type ClientSignEvent } from '@shared/signbridge/events';
import { defaultPhraseId, needsReview, type Phrase } from '@shared/signbridge/phrase';
import { DEFAULT_SIGN_LANGUAGE } from '@shared/signLanguages';
import type { Features } from '@shared/protocol';
import { useCall } from '../context/CallContext';
import { useSocket } from '../context/SocketContext';
import { RecognitionEngine, type EngineStatus } from './engine';
import { useFeatures } from './features';

const MAX_ENTRIES = 120;
const CONSENT_KEY = 'lb:sign-consent';
const FONT_KEY = 'lb:sign-font-scale';
export const FONT_SCALES = [1, 1.25, 1.5, 1.75, 2, 2.5] as const;

/** Why recognition is not running, when it is not. */
export type RecognitionBlocker = 'needs-consent' | 'turned-off' | 'camera-off' | 'no-camera' | null;

interface SignBridgeValue {
  config: Features['signBridge'];
  /** Feature flag for this user. */
  enabled: boolean;
  /** Sign Bridge is on in this call (someone signs). */
  active: boolean;
  iSign: boolean;
  peerSigns: boolean;
  signLanguage: string;
  entries: BridgeEvent[];
  // Signer side
  consent: boolean;
  giveConsent(): void;
  recognitionOn: boolean;
  setRecognitionOn(on: boolean): void;
  blocker: RecognitionBlocker;
  engine: EngineStatus | null;
  /** Phrase being recognized right now (local, instant). */
  live: Phrase | null;
  /** Uncertain phrase waiting for the signer's decision. */
  review: Phrase | null;
  confirmReview(): void;
  correctReview(text: string): void;
  discardReview(): void;
  sendTyped(text: string): boolean;
  sendNow(): void;
  // Display
  fontScale: number;
  setFontScale(n: number): void;
  panelOpen: boolean;
  setPanelOpen(open: boolean): void;
}

const Ctx = createContext<SignBridgeValue | null>(null);

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

/** Merge a bridge event into the conversation: partial/final share an id; an empty partial withdraws. */
export function mergeBridgeEvent(list: BridgeEvent[], ev: BridgeEvent): BridgeEvent[] {
  const idx = list.findIndex((e) => e.id === ev.id);
  const isPartial = ev.type === 'sign.partial' || ev.type === 'speech.partial';
  if (isPartial && !ev.text) return idx >= 0 ? list.filter((_, i) => i !== idx) : list;
  if (idx >= 0) {
    const cur = list[idx]!;
    if (isPartial && (cur.type === 'sign.final' || cur.type === 'speech.final')) return list; // late partial
    const copy = list.slice();
    copy[idx] = ev;
    return copy;
  }
  return [...list.slice(-(MAX_ENTRIES - 1)), ev];
}

export function SignBridgeProvider({ children }: { children: ReactNode }) {
  const config = useFeatures().signBridge;
  const call = useCall();
  const { socket } = useSocket();
  const { phase, callId, settings, peerSettings, localStream, camOn } = call;

  const enabled = config.enabled;
  const iSign = enabled && !!settings.signMode;
  const peerSigns = !!peerSettings?.signMode;
  const active = enabled && phase === 'active' && (iSign || peerSigns);
  const signLanguage = settings.signLanguage ?? DEFAULT_SIGN_LANGUAGE;

  const [entries, setEntries] = useState<BridgeEvent[]>([]);
  const [consent, setConsent] = useState(() => readStorage(CONSENT_KEY) === '1');
  const [recognitionOn, setRecognitionOn] = useState(true);
  const [engine, setEngine] = useState<EngineStatus | null>(null);
  const [live, setLive] = useState<Phrase | null>(null);
  const [reviews, setReviews] = useState<Phrase[]>([]);
  const [fontScale, setFontScaleState] = useState(() => Number(readStorage(FONT_KEY)) || 1.25);
  const [panelOpen, setPanelOpen] = useState(true);
  const engineRef = useRef<RecognitionEngine | null>(null);

  // Latest values for callbacks that outlive a render.
  const latest = useRef({ socket, callId, signLanguage, writtenLanguage: settings.subtitleLanguage });
  latest.current = { socket, callId, signLanguage, writtenLanguage: settings.subtitleLanguage };

  const send = useCallback((ev: ClientSignEvent) => {
    const { socket: s, callId: id } = latest.current;
    if (!s?.connected || !id) return false;
    s.emit(BRIDGE_EVENT, ev);
    return true;
  }, []);

  // New call → fresh conversation; the panel starts open.
  useEffect(() => {
    setEntries([]);
    setReviews([]);
    setLive(null);
    setPanelOpen(true);
    setRecognitionOn(true);
  }, [callId]);

  useEffect(() => {
    if (!socket || !enabled) return;
    const onBridge = (ev: BridgeEvent) => setEntries((list) => mergeBridgeEvent(list, ev));
    socket.on(BRIDGE_EVENT, onBridge);
    return () => {
      socket.off(BRIDGE_EVENT, onBridge);
    };
  }, [socket, enabled]);

  // ── On-device recognition lifecycle ─────────────────────────────────────
  const videoTrack = localStream?.getVideoTracks()[0] ?? null;
  const blocker: RecognitionBlocker = !consent ? 'needs-consent' : !recognitionOn ? 'turned-off' : !videoTrack ? 'no-camera' : !camOn ? 'camera-off' : null;
  const shouldRun = iSign && phase === 'active' && blocker === null;

  useEffect(() => {
    if (!shouldRun || !videoTrack) {
      setEngine(null);
      setLive(null);
      return;
    }
    const eng = new RecognitionEngine(
      { track: videoTrack, signLanguage, config },
      {
        onStatus: setEngine,
        onPartial: (p) => {
          setLive(p);
          send(signEventFromPhrase(p, 'sign.partial', latest.current.signLanguage));
        },
        onFinal: (p) => {
          setLive(null);
          // Uncertain phrases are never sent as fact: the signer reviews them first.
          if (needsReview(p)) setReviews((q) => [...q, p]);
          else send(signEventFromPhrase(p, 'sign.final', latest.current.signLanguage));
        },
      },
    );
    engineRef.current = eng;
    void eng.start();
    return () => {
      eng.stop();
      if (engineRef.current === eng) engineRef.current = null;
    };
  }, [shouldRun, videoTrack, signLanguage, config, send]);

  // ── Actions ─────────────────────────────────────────────────────────────
  const review = reviews[0] ?? null;
  const shiftReview = useCallback(() => setReviews((q) => q.slice(1)), []);

  const confirmReview = useCallback(() => {
    if (!review) return;
    send(signEventFromPhrase(review, 'sign.final', latest.current.signLanguage));
    shiftReview();
  }, [review, send, shiftReview]);

  const correctReview = useCallback(
    (text: string) => {
      if (!review || !text.trim()) return;
      // Same id: the correction replaces the tentative phrase on the other side.
      send(typedSignEvent(review.id, text, latest.current.writtenLanguage));
      shiftReview();
    },
    [review, send, shiftReview],
  );

  const discardReview = useCallback(() => {
    if (!review) return;
    send(withdrawSignEvent(review.id, latest.current.signLanguage));
    shiftReview();
  }, [review, send, shiftReview]);

  const sendTyped = useCallback((text: string) => (text.trim() ? send(typedSignEvent(defaultPhraseId(), text, latest.current.writtenLanguage)) : false), [send]);
  const sendNow = useCallback(() => engineRef.current?.flush(), []);

  const giveConsent = useCallback(() => {
    writeStorage(CONSENT_KEY, '1');
    setConsent(true);
    setRecognitionOn(true);
  }, []);

  const setFontScale = useCallback((n: number) => {
    const v = Math.min(2.5, Math.max(1, n));
    writeStorage(FONT_KEY, String(v));
    setFontScaleState(v);
  }, []);

  const value = useMemo<SignBridgeValue>(
    () => ({
      config, enabled, active, iSign, peerSigns, signLanguage, entries,
      consent, giveConsent, recognitionOn, setRecognitionOn, blocker, engine, live, review,
      confirmReview, correctReview, discardReview, sendTyped, sendNow,
      fontScale, setFontScale, panelOpen, setPanelOpen,
    }),
    [config, enabled, active, iSign, peerSigns, signLanguage, entries, consent, giveConsent, recognitionOn, blocker, engine, live, review, confirmReview, correctReview, discardReview, sendTyped, sendNow, fontScale, setFontScale, panelOpen],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSignBridge(): SignBridgeValue {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useSignBridge outside SignBridgeProvider');
  return ctx;
}
