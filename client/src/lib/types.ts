export type Plan = 'FREE' | 'PRO' | 'TEAM';

export interface Me {
  id: string;
  email: string;
  name: string;
  bio: string | null;
  avatarUrl: string | null;
  nativeLanguage: string;
  subtitleLanguage: string;
  autoDetect: boolean;
  showOriginal: boolean;
  voiceTranslation: boolean;
  voiceGender: 'female' | 'male';
  /** Sign Bridge: communicates in a sign language during calls. */
  signMode: boolean;
  /** ISO 639-3 sign language code. */
  signLanguage: string;
  plan: Plan;
  createdAt: string;
}

export interface UserSummary {
  id: string;
  name: string;
  avatarUrl: string | null;
  nativeLanguage: string;
  bio?: string | null;
  lastSeenAt?: string | null;
  online?: boolean;
  isContact?: boolean;
}

export type CallStatus = 'COMPLETED' | 'MISSED' | 'DECLINED' | 'CANCELED' | 'FAILED';

export interface CallRecord {
  id: string;
  direction: 'incoming' | 'outgoing';
  status: CallStatus;
  peer: UserSummary;
  myLanguage: string | null;
  peerLanguage: string | null;
  createdAt: string;
  durationSec: number | null;
}

export interface Health {
  ok: boolean;
  db: boolean;
  translation: {
    speechToText: { provider: string; configured: boolean };
    translation: { provider: string; configured: boolean };
    voice: { provider: string; configured: boolean };
    ready: boolean;
  };
}
