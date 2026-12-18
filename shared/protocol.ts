/** Socket.IO event payloads shared between client and server. */
import type { VoiceGender } from './languages.ts';

export interface PublicUser {
  id: string;
  name: string;
  avatarUrl: string | null;
  nativeLanguage: string;
  online?: boolean;
}

export interface CallSettings {
  /** Language this participant speaks. 'auto' = continuous language identification. */
  spokenLanguage: string | 'auto';
  /** Language this participant wants to READ / HEAR translations in. */
  subtitleLanguage: string;
  /** Hear an AI voice reading translations of the other participant. */
  voiceTranslation: boolean;
  /** Which voice reads translations to this participant. */
  voiceGender: VoiceGender;
  /**
   * Sign Bridge: this participant communicates in a sign language. Their signing is recognized
   * on their own device and sent as text; they read the other side's speech as captions in
   * `subtitleLanguage`, which is also the language of their typed messages.
   * Optional so that clients without Sign Bridge keep working; the server defaults it to false.
   */
  signMode?: boolean;
  /** ISO 639-3 code of the sign language (shared/signLanguages.ts). */
  signLanguage?: string;
}

/** Runtime feature configuration for the signed-in user (GET /api/features). */
export interface Features {
  signBridge: {
    enabled: boolean;
    /** Recognizer preference: 'auto' (best real model for the sign language), 'mock' (simulated demo) or a recognizer id. */
    recognizer: string;
    /** Target frames per second for on-device recognition. */
    fps: number;
    /** Base URL of the MediaPipe WASM and model files. */
    assetBase: string;
    /** The server can translate (machine translation and/or an LLM is configured). */
    translation: boolean;
    /** An LLM is configured to turn glosses into natural sentences. */
    llm: boolean;
    /** Text-to-speech is configured. */
    voice: boolean;
  };
}

export interface Caption {
  /** Stable utterance id. Partial updates and the final result share it. */
  id: string;
  speakerId: string;
  original: string;
  translated: string;
  sourceLang: string | null;
  targetLang: string;
  final: boolean;
  ts: number;
}

export type TranslationState = 'unavailable' | 'idle' | 'starting' | 'listening' | 'error';

export interface TranslationStatus {
  /** Whose pipeline this status describes. */
  userId: string;
  state: TranslationState;
  message?: string;
}

export interface IncomingCall {
  callId: string;
  from: PublicUser;
}

/** Mirrors RTCIceCandidateInit without depending on DOM typings (server side). */
export interface IceCandidate {
  candidate?: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export type SignalData =
  | { type: 'offer'; sdp: string }
  | { type: 'answer'; sdp: string }
  | { type: 'candidate'; candidate: IceCandidate }
  | { type: 'restart-request' }
  /** Camera / microphone on-off state, so the peer UI can show avatar + muted badge. */
  | { type: 'media'; video: boolean; audio: boolean };

export type CallEndReason = 'hangup' | 'declined' | 'canceled' | 'timeout' | 'peer-lost' | 'busy' | 'error';
