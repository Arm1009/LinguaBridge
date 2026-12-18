/**
 * Provider-agnostic interfaces for the translation pipeline:
 *   streaming speech-to-text  →  text translation  →  (optional) text-to-speech
 * Swap or add providers by implementing these and registering them in ./providers.ts.
 */

export interface SttCallbacks {
  /** Interim hypothesis for the current utterance (replaces previous partial). */
  onPartial(text: string, detectedLocale: string | null): void;
  /** Final text for the current utterance. Next partial starts a new utterance. */
  onFinal(text: string, detectedLocale: string | null): void;
  onReady(): void;
  onError(message: string, retryable: boolean): void;
}

export interface SttStreamOptions {
  /** Fixed recognition locale (e.g. 'hy-AM'). */
  locale?: string;
  /** Candidate locales for continuous language identification (max 10). */
  candidateLocales?: string[];
}

export interface SttStream {
  /** 16 kHz, 16-bit, mono, little-endian PCM. */
  write(pcm: Buffer): void;
  close(): Promise<void>;
}

export interface SpeechToTextProvider {
  readonly name: string;
  isConfigured(): boolean;
  createStream(opts: SttStreamOptions, cb: SttCallbacks): SttStream;
}

export interface TranslationProvider {
  readonly name: string;
  isConfigured(): boolean;
  /** `from` null → provider auto-detects the source language. Codes are provider codes. */
  translate(text: string, from: string | null, to: string): Promise<string>;
}

export interface TextToSpeechProvider {
  readonly name: string;
  isConfigured(): boolean;
  /** Returns MP3 audio. */
  synthesize(text: string, voice: string): Promise<Buffer>;
}
