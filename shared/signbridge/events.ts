/**
 * Sign Bridge realtime events. They travel over the existing Socket.IO connection as the
 * `bridge` event, in both directions:
 *
 *   client → server   sign.partial | sign.final           (ClientSignEvent, validated by parseClientSignEvent)
 *   server → clients  sign.partial | sign.final           (BridgeEvent, sent to both call participants)
 *                     speech.partial | speech.final       (BridgeEvent, derived from the speech pipeline)
 *
 * Every BridgeEvent carries: id, speakerId, lang, text, confidence, timestamp.
 * A partial and its final share the id and replace each other in place. A sign.partial with
 * empty text withdraws a tentative phrase (the signer discarded it).
 */
import { getLanguage, isLanguageCode, LANGUAGES } from '../languages.ts';
import { getSignLanguage, isSignLanguageCode } from '../signLanguages.ts';
import type { Caption } from '../protocol.ts';

export const BRIDGE_EVENT = 'bridge';

export type BridgeEventType = 'sign.partial' | 'sign.final' | 'speech.partial' | 'speech.final';
export type BridgeSource = 'recognized' | 'typed' | 'speech';

export interface BridgeEvent {
  type: BridgeEventType;
  id: string;
  speakerId: string;
  /** Language of `text`: an app language code (en, ru, …) or a sign language code (ase, rsl, …) for raw glosses. */
  lang: string;
  text: string;
  /** 0..1, or null when the source reports none (the cloud speech recognizer does not). */
  confidence: number | null;
  /** Server time, ms since the epoch. */
  timestamp: number;
  source: BridgeSource;
  /** What was signed, typed or said before translation; null when `text` is itself the original. */
  original: { lang: string; text: string } | null;
  /** The recognizer was unsure about part of this phrase (the signer chose to send it anyway). */
  uncertain?: boolean;
  /** A partial whose translation has not arrived yet: `text` is still the original. */
  pending?: boolean;
}

export interface ClientSignEvent {
  type: 'sign.partial' | 'sign.final';
  /** Client-chosen phrase id; the server namespaces it per user. */
  id: string;
  /** Sign language code for recognized glosses; the signer's written language for typed text. */
  lang: string;
  text: string;
  confidence: number;
  source: 'recognized' | 'typed';
  uncertain?: boolean;
}

export const BRIDGE_LIMITS = { idMax: 64, textMax: 500 } as const;
const ID_RE = /^[A-Za-z0-9_-]+$/;

export type ParseResult = { ok: true; event: ClientSignEvent } | { ok: false; error: string };

/** Validate an untrusted client payload. Hand-written (no zod) so the client can share it. */
export function parseClientSignEvent(input: unknown): ParseResult {
  if (!input || typeof input !== 'object') return { ok: false, error: 'payload must be an object' };
  const o = input as Record<string, unknown>;
  if (o.type !== 'sign.partial' && o.type !== 'sign.final') return { ok: false, error: 'type must be sign.partial or sign.final' };
  if (typeof o.id !== 'string' || !o.id || o.id.length > BRIDGE_LIMITS.idMax || !ID_RE.test(o.id)) return { ok: false, error: 'invalid id' };
  if (o.source !== 'recognized' && o.source !== 'typed') return { ok: false, error: 'source must be recognized or typed' };
  if (typeof o.text !== 'string') return { ok: false, error: 'text must be a string' };
  const text = o.text.trim();
  if (text.length > BRIDGE_LIMITS.textMax) return { ok: false, error: 'text too long' };
  if (o.type === 'sign.final' && !text) return { ok: false, error: 'final text must not be empty' };
  if (typeof o.confidence !== 'number' || !Number.isFinite(o.confidence) || o.confidence < 0 || o.confidence > 1) return { ok: false, error: 'confidence must be within 0..1' };
  if (typeof o.lang !== 'string') return { ok: false, error: 'lang must be a string' };
  if (o.source === 'recognized' && !isSignLanguageCode(o.lang)) return { ok: false, error: 'recognized text must be in a supported sign language' };
  if (o.source === 'typed' && !isLanguageCode(o.lang)) return { ok: false, error: 'typed text must be in a supported written language' };
  if (o.uncertain !== undefined && typeof o.uncertain !== 'boolean') return { ok: false, error: 'uncertain must be a boolean' };
  return {
    ok: true,
    event: { type: o.type, id: o.id, lang: o.lang, text, confidence: o.confidence, source: o.source, ...(o.uncertain !== undefined ? { uncertain: o.uncertain } : {}) },
  };
}

export function serverSignId(userId: string, clientId: string): string {
  return `${userId}:sign:${clientId}`;
}

/** App language code for a translator code ('zh-Hans' → 'zh'); unknown codes pass through. */
function appCode(translatorOrAppCode: string | null): string {
  if (!translatorOrAppCode) return 'und';
  return LANGUAGES.find((l) => l.translatorCode === translatorOrAppCode || l.code === translatorOrAppCode)?.code ?? translatorOrAppCode;
}

/** The speech pipeline's Caption, as a speech.partial / speech.final bridge event. */
export function speechEventFromCaption(c: Caption): BridgeEvent {
  const translated = !!c.translated;
  const differs = translated && c.translated !== c.original;
  return {
    type: c.final ? 'speech.final' : 'speech.partial',
    id: c.id,
    speakerId: c.speakerId,
    lang: translated ? c.targetLang : appCode(c.sourceLang),
    text: translated ? c.translated : c.original,
    confidence: null,
    timestamp: c.ts,
    source: 'speech',
    original: differs ? { lang: appCode(c.sourceLang), text: c.original } : null,
    ...(!translated && !c.final ? { pending: true } : {}),
  };
}

/** Human-readable name of a bridge language code (spoken or sign). */
export function bridgeLanguageName(code: string): string {
  return getSignLanguage(code)?.short ?? getSignLanguage(code)?.name ?? getLanguage(code)?.name ?? code;
}

// ── Client-side builders (used by the signer's device and by tests) ─────────

const round3 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000;

/** A recognized phrase (see phrase.ts) as a sign.partial / sign.final event. */
export function signEventFromPhrase(
  phrase: { id: string; gloss: string; confidence: number; uncertain: boolean },
  type: 'sign.partial' | 'sign.final',
  signLanguage: string,
): ClientSignEvent {
  return { type, id: phrase.id, lang: signLanguage, text: phrase.gloss, confidence: round3(phrase.confidence), source: 'recognized', ...(phrase.uncertain ? { uncertain: true } : {}) };
}

/** A typed message (manual fallback, or a correction of a recognized phrase reusing its id). */
export function typedSignEvent(id: string, text: string, writtenLanguage: string): ClientSignEvent {
  return { type: 'sign.final', id, lang: writtenLanguage, text: text.trim(), confidence: 1, source: 'typed' };
}

/** Withdraw a tentative phrase the signer discarded. */
export function withdrawSignEvent(id: string, signLanguage: string): ClientSignEvent {
  return { type: 'sign.partial', id, lang: signLanguage, text: '', confidence: 0, source: 'recognized' };
}
