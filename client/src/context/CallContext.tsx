import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Caption, CallEndReason, CallSettings, IncomingCall, PublicUser, SignalData, TranslationStatus } from '@shared/protocol';
import { useSocket } from './SocketContext';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { api } from '../lib/api';
import { PcmCapture, primeAudioContext } from '../lib/pcmCapture';
import { startRingtone } from '../lib/ringtone';
import { useFeatures } from '../signbridge/features';

export type CallPhase = 'idle' | 'outgoing' | 'connecting' | 'active' | 'ended';

interface CallValue {
  phase: CallPhase;
  callId: string | null;
  peer: PublicUser | null;
  peerSettings: CallSettings | null;
  settings: CallSettings;
  incoming: IncomingCall | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  micOn: boolean;
  camOn: boolean;
  peerMedia: { video: boolean; audio: boolean };
  /** Media path is (re)negotiating — network blip, ICE restart, or peer socket reconnecting. */
  reconnecting: boolean;
  peerReconnecting: boolean;
  endReason: CallEndReason | null;
  startedAt: number | null;
  captions: Caption[];
  statuses: Record<string, TranslationStatus>;
  voicePlaying: boolean;
  startCall(peer: PublicUser): Promise<void>;
  accept(): Promise<void>;
  decline(): void;
  hangUp(): void;
  toggleMic(): void;
  toggleCam(): void;
  updateSettings(patch: Partial<CallSettings>): void;
  reset(): void;
}

const CallContext = createContext<CallValue | null>(null);
const MAX_CAPTIONS = 40;

const MEDIA_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: 'user' },
};

async function getMedia(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia(MEDIA_CONSTRAINTS);
  } catch (err) {
    // Fall back to audio-only if there's no camera / camera denied.
    if ((err as DOMException).name === 'NotFoundError' || (err as DOMException).name === 'NotReadableError' || (err as DOMException).name === 'OverconstrainedError') {
      return navigator.mediaDevices.getUserMedia({ audio: MEDIA_CONSTRAINTS.audio });
    }
    throw err;
  }
}

/** Saved while a call is connected so a tab reload can rejoin it within the server's grace period. */
const RESUME_KEY = 'lb:active-call';
interface ResumeInfo {
  callId: string;
  role: 'caller' | 'callee';
  peer: PublicUser;
  settings: CallSettings;
  startedAt: number | null;
  micOn: boolean;
  camOn: boolean;
}
function readResume(): ResumeInfo | null {
  try {
    const raw = sessionStorage.getItem(RESUME_KEY);
    return raw ? (JSON.parse(raw) as ResumeInfo) : null;
  } catch {
    return null;
  }
}
function clearResume() {
  try {
    sessionStorage.removeItem(RESUME_KEY);
  } catch {
    /* storage unavailable */
  }
}

function mediaErrorMessage(err: unknown): string {
  const name = (err as DOMException)?.name;
  if (name === 'NotAllowedError') return 'Camera/microphone permission was denied. Allow access in your browser settings.';
  if (name === 'NotFoundError') return 'No microphone found.';
  if (!window.isSecureContext) return 'Calls require HTTPS (or localhost).';
  return 'Could not access camera or microphone.';
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { socket } = useSocket();
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const signBridgeEnabled = useFeatures().signBridge.enabled;

  const defaultSettings = useCallback(
    (): CallSettings => ({
      spokenLanguage: user?.autoDetect ? 'auto' : (user?.nativeLanguage ?? 'en'),
      subtitleLanguage: user?.subtitleLanguage ?? 'en',
      voiceTranslation: user?.voiceTranslation ?? false,
      voiceGender: user?.voiceGender ?? 'female',
      // Sign Bridge: only when the feature is enabled for this user, so a disabled flag never affects calls.
      signMode: signBridgeEnabled && (user?.signMode ?? false),
      signLanguage: user?.signLanguage ?? 'ase',
    }),
    [user, signBridgeEnabled],
  );

  // A call interrupted by a tab reload starts in 'connecting' so the call screen stays up while we rejoin.
  const [resumeInfo] = useState(readResume);
  const [phase, setPhase] = useState<CallPhase>(resumeInfo ? 'connecting' : 'idle');
  const [callId, setCallId] = useState<string | null>(null);
  const [peer, setPeer] = useState<PublicUser | null>(resumeInfo?.peer ?? null);
  const [peerSettings, setPeerSettings] = useState<CallSettings | null>(null);
  const [settings, setSettings] = useState<CallSettings>(() => resumeInfo?.settings ?? defaultSettings());
  const [incoming, setIncoming] = useState<IncomingCall | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [peerMedia, setPeerMedia] = useState({ video: true, audio: true });
  const camOnRef = useRef(true);
  const [reconnecting, setReconnecting] = useState(false);
  const [peerReconnecting, setPeerReconnecting] = useState(false);
  const [endReason, setEndReason] = useState<CallEndReason | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [statuses, setStatuses] = useState<Record<string, TranslationStatus>>({});
  const [voicePlaying, setVoicePlaying] = useState(false);

  // Refs mirror state for use inside socket/RTC callbacks.
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const roleRef = useRef<'caller' | 'callee' | null>(null);
  const callIdRef = useRef<string | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const pendingIce = useRef<RTCIceCandidateInit[]>([]);
  const captureRef = useRef<PcmCapture | null>(null);
  const settingsRef = useRef(settings);
  const micOnRef = useRef(true);
  const voiceQueue = useRef<ArrayBuffer[]>([]);
  const voiceAudio = useRef<HTMLAudioElement | null>(null);
  const restartTimer = useRef<number | null>(null);
  const finalizedIds = useRef(new Set<string>());
  const resumeRef = useRef<ResumeInfo | null>(resumeInfo);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Remember the connected call so a reload can rejoin it; forget it once the call is over.
  useEffect(() => {
    if (callId && peer && roleRef.current && (phase === 'connecting' || phase === 'active')) {
      try {
        const info: ResumeInfo = { callId, role: roleRef.current, peer, settings, startedAt, micOn, camOn };
        sessionStorage.setItem(RESUME_KEY, JSON.stringify(info));
      } catch {
        /* storage unavailable: reload simply won't rejoin */
      }
    } else if (phase === 'ended' || (phase === 'idle' && !resumeRef.current)) {
      clearResume();
    }
  }, [callId, peer, phase, settings, startedAt, micOn, camOn]);

  // Keep defaults in sync with profile while idle.
  useEffect(() => {
    if (phase === 'idle') setSettings(defaultSettings());
  }, [defaultSettings, phase]);

  // ── Cleanup ────────────────────────────────────────────────────────────
  const teardown = useCallback(() => {
    if (restartTimer.current) window.clearTimeout(restartTimer.current);
    restartTimer.current = null;
    void captureRef.current?.stop();
    captureRef.current = null;
    pcRef.current?.getSenders().forEach((s) => s.track?.stop());
    pcRef.current?.close();
    pcRef.current = null;
    localRef.current?.getTracks().forEach((t) => t.stop());
    localRef.current = null;
    pendingIce.current = [];
    voiceQueue.current = [];
    voiceAudio.current?.pause();
    voiceAudio.current = null;
    roleRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setReconnecting(false);
    setPeerReconnecting(false);
    setVoicePlaying(false);
  }, []);

  const finish = useCallback(
    (reason: CallEndReason) => {
      teardown();
      callIdRef.current = null;
      setEndReason(reason);
      setPhase('ended');
    },
    [teardown],
  );

  const reset = useCallback(() => {
    teardown();
    callIdRef.current = null;
    setPhase('idle');
    setCallId(null);
    setPeer(null);
    setPeerSettings(null);
    setEndReason(null);
    setStartedAt(null);
    setCaptions([]);
    setStatuses({});
    finalizedIds.current.clear();
    setMicOn(true);
    micOnRef.current = true;
    setCamOn(true);
    camOnRef.current = true;
    setPeerMedia({ video: true, audio: true });
  }, [teardown]);

  // ── Signaling helpers ──────────────────────────────────────────────────
  const signal = useCallback(
    (data: SignalData) => {
      if (socket && callIdRef.current) socket.emit('rtc:signal', { callId: callIdRef.current, data });
    },
    [socket],
  );

  const sendOffer = useCallback(
    async (iceRestart = false) => {
      const pc = pcRef.current;
      if (!pc || roleRef.current !== 'caller') return;
      if (pc.signalingState !== 'stable') return; // a negotiation is already underway
      const offer = await pc.createOffer({ iceRestart });
      await pc.setLocalDescription(offer);
      signal({ type: 'offer', sdp: offer.sdp! });
    },
    [signal],
  );

  /** ICE restart: the caller re-offers; the callee asks the caller to. */
  const requestIceRestart = useCallback(() => {
    if (roleRef.current === 'caller') void sendOffer(true).catch((e) => console.warn('ICE restart failed', e));
    else signal({ type: 'restart-request' });
  }, [sendOffer, signal]);

  const createPeerConnection = useCallback(async () => {
    const { iceServers } = await api.get<{ iceServers: RTCIceServer[] }>('/api/ice-servers');
    const pc = new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle' });
    pcRef.current = pc;
    localRef.current?.getTracks().forEach((t) => pc.addTrack(t, localRef.current!));

    pc.onicecandidate = (e) => {
      if (e.candidate) signal({ type: 'candidate', candidate: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => {
      setRemoteStream(e.streams[0] ?? new MediaStream([e.track]));
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'connected') {
        if (restartTimer.current) window.clearTimeout(restartTimer.current);
        restartTimer.current = null;
        // (Re)announce our camera/mic state — covers reconnects and early toggles.
        signal({ type: 'media', video: camOnRef.current, audio: micOnRef.current });
        setReconnecting(false);
        setPhase('active');
        setStartedAt((s) => s ?? Date.now());
      } else if (st === 'disconnected') {
        // Often transient; restart ICE if it doesn't recover quickly.
        setReconnecting(true);
        if (!restartTimer.current) {
          restartTimer.current = window.setTimeout(() => {
            restartTimer.current = null;
            if (pc.connectionState !== 'connected') requestIceRestart();
          }, 3000);
        }
      } else if (st === 'failed') {
        setReconnecting(true);
        requestIceRestart();
      }
    };
    // A camera that is off must stay detached on a new connection too, so the peer keeps showing the avatar.
    if (!camOnRef.current) {
      const videoSender = pc.getTransceivers().find((t) => t.receiver.track.kind === 'video')?.sender;
      void videoSender?.replaceTrack(null).catch(() => {});
    }
    return pc;
  }, [signal, requestIceRestart]);

  /** Replace the peer connection, keeping the local camera/mic (used when the peer reloaded its page). */
  const rebuildPeerConnection = useCallback(async () => {
    if (restartTimer.current) window.clearTimeout(restartTimer.current);
    restartTimer.current = null;
    pcRef.current?.close();
    pcRef.current = null;
    pendingIce.current = [];
    setRemoteStream(null);
    return createPeerConnection();
  }, [createPeerConnection]);

  // ── Translation audio uplink ───────────────────────────────────────────
  const startTranslationUplink = useCallback(async () => {
    if (!socket || !localRef.current || !callIdRef.current) return;
    // Sign Bridge: a signer's microphone is not transcribed (their messages come from signing or typing).
    if (settingsRef.current.signMode) return;
    const id = callIdRef.current;
    socket.emit('stt:start', { callId: id });
    if (!localRef.current.getAudioTracks().length) return;
    if (!captureRef.current) {
      captureRef.current = new PcmCapture((pcm) => {
        // Gate: muted mic, AI voice playing (prevents re-recognizing the translated voice), or sign mode.
        if (!micOnRef.current || voiceAudio.current || settingsRef.current.signMode) return;
        if (socket.connected && callIdRef.current) socket.volatile.emit('stt:audio', callIdRef.current, pcm);
      });
      try {
        await captureRef.current.start(localRef.current);
      } catch (e) {
        console.warn('Audio capture for translation failed', e);
        toast('Live translation could not access your microphone audio', 'error');
      }
    }
  }, [socket, toast]);

  // ── Voice translation playback (optional) ──────────────────────────────
  const playNextVoice = useCallback(() => {
    if (voiceAudio.current) return;
    const next = voiceQueue.current.shift();
    if (!next) {
      setVoicePlaying(false);
      if (socket && callIdRef.current) socket.emit('stt:pause', { callId: callIdRef.current, paused: !micOnRef.current });
      return;
    }
    const url = URL.createObjectURL(new Blob([next], { type: 'audio/mpeg' }));
    const audio = new Audio(url);
    voiceAudio.current = audio;
    setVoicePlaying(true);
    if (socket && callIdRef.current) socket.emit('stt:pause', { callId: callIdRef.current, paused: true });
    const done = () => {
      URL.revokeObjectURL(url);
      voiceAudio.current = null;
      playNextVoice();
    };
    audio.onended = done;
    audio.onerror = done;
    audio.play().catch(done);
  }, [socket]);

  // ── Rejoin after a page reload ─────────────────────────────────────────
  const resumeCall = useCallback(async () => {
    const info = resumeRef.current;
    resumeRef.current = null;
    if (!info || !socket) return;
    let stream: MediaStream;
    try {
      stream = await getMedia();
    } catch (e) {
      toast(mediaErrorMessage(e), 'error');
      socket.emit('call:end', { callId: info.callId });
      return finish('error');
    }
    localRef.current = stream;
    setLocalStream(stream);
    micOnRef.current = info.micOn;
    stream.getAudioTracks().forEach((t) => (t.enabled = info.micOn));
    setMicOn(info.micOn);
    const cam = info.camOn && stream.getVideoTracks().length > 0;
    camOnRef.current = cam;
    stream.getVideoTracks().forEach((t) => (t.enabled = cam));
    setCamOn(cam);
    roleRef.current = info.role;
    callIdRef.current = info.callId;
    setCallId(info.callId);
    setStartedAt(info.startedAt);
    settingsRef.current = info.settings;
    try {
      // Ready before rejoining, so the peer's offer (or restart request) finds a connection to land on.
      await createPeerConnection();
    } catch (e) {
      console.error(e);
      socket.emit('call:end', { callId: info.callId });
      return finish('error');
    }
    socket.emit('call:rejoin', { callId: info.callId, fresh: true }, (res: { ok?: boolean; peer?: PublicUser; peerSettings?: CallSettings }) => {
      if (!res?.ok) return finish('peer-lost');
      if (res.peer) setPeer(res.peer);
      if (res.peerSettings) setPeerSettings(res.peerSettings);
      socket.emit('call:settings', { callId: info.callId, settings: settingsRef.current });
      void startTranslationUplink();
    });
  }, [socket, toast, finish, createPeerConnection, startTranslationUplink]);

  // ── Socket events ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!socket) return;

    const onIncoming = (inc: IncomingCall) => {
      if (callIdRef.current) return; // busy; server also guards this
      setIncoming(inc);
    };
    const onHandledElsewhere = ({ callId: id }: { callId: string }) => setIncoming((i) => (i?.callId === id ? null : i));

    const onAccepted = async ({ callId: id, peerSettings: ps }: { callId: string; peerSettings: CallSettings }) => {
      if (id !== callIdRef.current) return;
      setPeerSettings(ps);
      setPhase('connecting');
      try {
        await createPeerConnection();
        await sendOffer();
        await startTranslationUplink();
      } catch (e) {
        console.error(e);
        socket.emit('call:end', { callId: id });
        finish('error');
      }
    };

    const onSignal = async ({ callId: id, data }: { callId: string; data: SignalData }) => {
      const pc = pcRef.current;
      if (id !== callIdRef.current || !pc) return;
      try {
        if (data.type === 'offer') {
          await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
          for (const c of pendingIce.current.splice(0)) await pc.addIceCandidate(c).catch(() => {});
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          signal({ type: 'answer', sdp: answer.sdp! });
        } else if (data.type === 'answer') {
          if (pc.signalingState !== 'have-local-offer') return;
          await pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
          for (const c of pendingIce.current.splice(0)) await pc.addIceCandidate(c).catch(() => {});
        } else if (data.type === 'candidate') {
          if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
          else pendingIce.current.push(data.candidate);
        } else if (data.type === 'restart-request') {
          await sendOffer(true);
        } else if (data.type === 'media') {
          setPeerMedia({ video: !!data.video, audio: !!data.audio });
        }
      } catch (e) {
        console.warn('Signaling error', e);
      }
    };

    const onEnded = ({ callId: id, reason }: { callId: string; reason: CallEndReason }) => {
      setIncoming((i) => (i?.callId === id ? null : i));
      if (id === callIdRef.current) finish(reason);
    };

    const onPeerSettings = ({ callId: id, settings: s }: { callId: string; settings: CallSettings }) => {
      if (id === callIdRef.current) setPeerSettings(s);
    };
    const onPeerReconnecting = ({ callId: id }: { callId: string }) => id === callIdRef.current && setPeerReconnecting(true);
    const onPeerReconnected = ({ callId: id, fresh }: { callId: string; fresh?: boolean }) => {
      if (id !== callIdRef.current) return;
      setPeerReconnecting(false);
      if (fresh) {
        // The peer reloaded its page: its old connection is gone, so start over with a new one.
        setReconnecting(true);
        void rebuildPeerConnection()
          .then(() => (roleRef.current === 'caller' ? sendOffer() : signal({ type: 'restart-request' })))
          .catch((e) => console.warn('Reconnecting to the peer failed', e));
      } else if (roleRef.current === 'caller') void sendOffer(true).catch(() => {});
    };

    const onCaption = (c: Caption) => {
      if (finalizedIds.current.has(c.id) && !c.final) return; // late partial after final → drop
      if (c.final) finalizedIds.current.add(c.id);
      setCaptions((list) => {
        const idx = list.findIndex((x) => x.id === c.id);
        if (idx >= 0) {
          const copy = list.slice();
          copy[idx] = c;
          return copy;
        }
        return [...list.slice(-(MAX_CAPTIONS - 1)), c];
      });
    };
    const onStatus = (s: TranslationStatus) => setStatuses((prev) => ({ ...prev, [s.userId]: s }));
    const onVoice = ({ audio }: { captionId: string; audio: ArrayBuffer }) => {
      if (!settingsRef.current.voiceTranslation) return;
      voiceQueue.current.push(audio);
      playNextVoice();
    };

    // Socket reconnected mid-call: re-bind to the call, resume translation, refresh ICE.
    const onConnect = () => {
      const id = callIdRef.current;
      if (!id && resumeRef.current) return void resumeCall();
      if (!id || !pcRef.current) return;
      socket.emit('call:rejoin', { callId: id }, (res: { ok?: boolean; error?: string; peerSettings?: CallSettings }) => {
        if (!res?.ok) return finish('peer-lost');
        if (res.peerSettings) setPeerSettings(res.peerSettings);
        socket.emit('call:settings', { callId: id, settings: settingsRef.current });
        if (!settingsRef.current.signMode) socket.emit('stt:start', { callId: id });
        if (pcRef.current?.connectionState !== 'connected') requestIceRestart();
      });
    };
    const onDisconnect = () => {
      if (callIdRef.current && pcRef.current) setReconnecting(true);
    };

    socket.on('call:incoming', onIncoming);
    socket.on('call:handled-elsewhere', onHandledElsewhere);
    socket.on('call:accepted', onAccepted);
    socket.on('rtc:signal', onSignal);
    socket.on('call:ended', onEnded);
    socket.on('call:peer-settings', onPeerSettings);
    socket.on('call:peer-reconnecting', onPeerReconnecting);
    socket.on('call:peer-reconnected', onPeerReconnected);
    socket.on('caption', onCaption);
    socket.on('translation:status', onStatus);
    socket.on('voice', onVoice);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    if (socket.connected && resumeRef.current) void resumeCall();
    return () => {
      socket.off('call:incoming', onIncoming);
      socket.off('call:handled-elsewhere', onHandledElsewhere);
      socket.off('call:accepted', onAccepted);
      socket.off('rtc:signal', onSignal);
      socket.off('call:ended', onEnded);
      socket.off('call:peer-settings', onPeerSettings);
      socket.off('call:peer-reconnecting', onPeerReconnecting);
      socket.off('call:peer-reconnected', onPeerReconnected);
      socket.off('caption', onCaption);
      socket.off('translation:status', onStatus);
      socket.off('voice', onVoice);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, [socket, createPeerConnection, rebuildPeerConnection, resumeCall, sendOffer, signal, finish, startTranslationUplink, playNextVoice, requestIceRestart]);

  // Ringtones
  useEffect(() => {
    if (incoming) return startRingtone('incoming');
  }, [incoming]);
  useEffect(() => {
    if (phase === 'outgoing') return startRingtone('outgoing');
  }, [phase]);

  // Tear down media if the user logs out / provider unmounts.
  useEffect(() => () => teardown(), [teardown]);

  // ── Public actions ─────────────────────────────────────────────────────
  const startCall = useCallback(
    async (target: PublicUser) => {
      if (!socket?.connected) return toast('Not connected to the server yet', 'error');
      if (callIdRef.current) return toast('You are already in a call', 'error');
      reset();
      primeAudioContext();
      const s = defaultSettings();
      setSettings(s);
      setPeer(target);
      setPhase('outgoing');
      navigate('/call');
      let stream: MediaStream;
      try {
        stream = await getMedia();
      } catch (e) {
        toast(mediaErrorMessage(e), 'error');
        return finish('error');
      }
      localRef.current = stream;
      setLocalStream(stream);
      setCamOn((camOnRef.current = stream.getVideoTracks().length > 0));
      roleRef.current = 'caller';
      socket.emit('call:invite', { calleeId: target.id, settings: s }, (res: { callId?: string; error?: string }) => {
        if (!res?.callId) {
          toast(res?.error ?? 'Could not start the call', 'error');
          return finish('error');
        }
        // User hung up before the server acknowledged the invite.
        if (roleRef.current !== 'caller') return socket.emit('call:end', { callId: res.callId });
        callIdRef.current = res.callId;
        setCallId(res.callId);
      });
    },
    [socket, toast, reset, defaultSettings, navigate, finish],
  );

  const accept = useCallback(async () => {
    const inc = incoming;
    if (!inc || !socket) return;
    setIncoming(null);
    reset();
    primeAudioContext();
    const s = defaultSettings();
    setSettings(s);
    setPeer(inc.from);
    setPhase('connecting');
    navigate('/call');
    try {
      const stream = await getMedia();
      localRef.current = stream;
      setLocalStream(stream);
      setCamOn((camOnRef.current = stream.getVideoTracks().length > 0));
      roleRef.current = 'callee';
      callIdRef.current = inc.callId;
      setCallId(inc.callId);
      // Create the peer connection BEFORE accepting so the caller's offer can't race us.
      await createPeerConnection();
    } catch (e) {
      toast(mediaErrorMessage(e), 'error');
      socket.emit('call:decline', { callId: inc.callId });
      return finish('error');
    }
    socket.emit('call:accept', { callId: inc.callId, settings: s }, async (res: { ok?: boolean; error?: string; peerSettings?: CallSettings }) => {
      if (!res?.ok) {
        toast(res?.error ?? 'Call is no longer available', 'error');
        return finish('canceled');
      }
      setPeerSettings(res.peerSettings ?? null);
      await startTranslationUplink();
    });
  }, [incoming, socket, reset, defaultSettings, navigate, createPeerConnection, toast, finish, startTranslationUplink]);

  const decline = useCallback(() => {
    if (incoming && socket) socket.emit('call:decline', { callId: incoming.callId });
    setIncoming(null);
  }, [incoming, socket]);

  const hangUp = useCallback(() => {
    if (socket && callIdRef.current) socket.emit('call:end', { callId: callIdRef.current });
    finish('hangup');
  }, [socket, finish]);

  const toggleMic = useCallback(() => {
    const next = !micOnRef.current;
    micOnRef.current = next;
    localRef.current?.getAudioTracks().forEach((t) => (t.enabled = next));
    setMicOn(next);
    if (socket && callIdRef.current) socket.emit('stt:pause', { callId: callIdRef.current, paused: !next });
    signal({ type: 'media', video: camOnRef.current, audio: next });
  }, [socket, signal]);

  const toggleCam = useCallback(() => {
    const tracks = localRef.current?.getVideoTracks() ?? [];
    if (!tracks.length) return toast('No camera available', 'info');
    const next = !tracks[0]!.enabled;
    tracks.forEach((t) => (t.enabled = next));
    // Detach the track while off so the remote side gets a 'mute' event and shows the avatar.
    // (The transceiver's receiver kind identifies the video m-line even while our sender track is null.)
    const videoSender = pcRef.current?.getTransceivers().find((t) => t.receiver.track.kind === 'video')?.sender;
    void videoSender?.replaceTrack(next ? tracks[0]! : null).catch(() => {});
    camOnRef.current = next;
    setCamOn(next);
    signal({ type: 'media', video: next, audio: micOnRef.current });
  }, [toast, signal]);

  const updateSettings = useCallback(
    (patch: Partial<CallSettings>) => {
      // Sign mode switched mid-call: stop or (re)start transcription of this participant's microphone.
      const signModeChanged = patch.signMode !== undefined && patch.signMode !== !!settingsRef.current.signMode;
      // The state updater below may run later; the uplink gate reads the ref, so update it now.
      settingsRef.current = { ...settingsRef.current, ...patch };
      if (signModeChanged && socket && callIdRef.current) {
        if (patch.signMode) socket.emit('stt:stop', { callId: callIdRef.current });
        else queueMicrotask(() => void startTranslationUplink());
      }
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        settingsRef.current = next;
        if (socket && callIdRef.current) socket.emit('call:settings', { callId: callIdRef.current, settings: next });
        if (patch.voiceTranslation === false) {
          voiceQueue.current = [];
          voiceAudio.current?.pause();
          voiceAudio.current = null;
          setVoicePlaying(false);
        }
        return next;
      });
    },
    [socket, startTranslationUplink],
  );

  // Warn before closing the tab mid-call.
  useEffect(() => {
    if (phase !== 'active' && phase !== 'connecting') return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [phase]);

  const value = useMemo<CallValue>(
    () => ({
      phase, callId, peer, peerSettings, settings, incoming, localStream, remoteStream, micOn, camOn, peerMedia, reconnecting, peerReconnecting,
      endReason, startedAt, captions, statuses, voicePlaying,
      startCall, accept, decline, hangUp, toggleMic, toggleCam, updateSettings, reset,
    }),
    [phase, callId, peer, peerSettings, settings, incoming, localStream, remoteStream, micOn, camOn, peerMedia, reconnecting, peerReconnecting, endReason, startedAt, captions, statuses, voicePlaying, startCall, accept, decline, hangUp, toggleMic, toggleCam, updateSettings, reset],
  );

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}

export function useCall() {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall outside CallProvider');
  return ctx;
}
