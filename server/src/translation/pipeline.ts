import { getLanguage, languageFromLocale, LANGUAGES, MAX_AUTO_DETECT_LANGUAGES } from '../../../shared/languages.ts';
import type { Caption, CallSettings, TranslationState } from '../../../shared/protocol.ts';
import { stt, translator, tts } from './providers.ts';
import type { SttStream } from './types.ts';
import type { ContextLine } from './contextual.ts';
import { CONTEXTUAL_TRANSLATORS } from './llm.ts';

/** Minimum gap between translations of interim (partial) hypotheses. */
const PARTIAL_INTERVAL_MS = 350;
const MAX_RESTARTS = 5;
/** How many previous final sentences Claude sees as context. */
const CONTEXT_LINES = 6;

export interface PipelineHooks {
  speakerId: string;
  getSpeakerSettings(): CallSettings;
  getListenerSettings(): CallSettings;
  /** Deliver a caption to both participants (speaker sees own words, listener the translation). */
  emitCaption(c: Caption): void;
  emitVoice(captionId: string, audio: Buffer): void;
  emitStatus(state: TranslationState, message?: string): void;
}

interface Utterance {
  id: string;
  original: string;
  translated: string;
  sourceLang: string | null; // translator code
  final: boolean;
  /** Text most recently sent for translation; avoids re-translating identical partials. */
  translatedFrom: string;
}

/**
 * One SpeakerPipeline per participant per call:
 *   mic PCM → streaming STT → (partial: throttled / final: always) translate → captions (+ optional TTS)
 * It is completely independent of the WebRTC media path: if it fails, the call continues.
 */
export class SpeakerPipeline {
  private stream: SttStream | null = null;
  private generation = 0;
  private seq = 0;
  private current: Utterance | null = null;
  private partialTimer: NodeJS.Timeout | null = null;
  private partialInFlight = false;
  private lastPartialAt = 0;
  private restarts = 0;
  private restartTimer: NodeJS.Timeout | null = null;
  private stopped = false;
  private paused = false;
  /** Recent final sentences of this speaker, for context-aware translation. */
  private context: ContextLine[] = [];

  constructor(private hooks: PipelineHooks) {}

  start() {
    this.stopped = false;
    if (!stt.isConfigured() || !translator.isConfigured()) {
      this.hooks.emitStatus('unavailable', 'Translation is not configured on the server (set AZURE_SPEECH_KEY, AZURE_SPEECH_REGION and AZURE_TRANSLATOR_KEY).');
      return;
    }
    this.openStream();
  }

  private openStream() {
    const gen = ++this.generation;
    const spoken = this.hooks.getSpeakerSettings().spokenLanguage;
    const lang = spoken === 'auto' ? null : getLanguage(spoken);
    this.hooks.emitStatus('starting');
    const guard = <T extends unknown[]>(fn: (...a: T) => void) => (...a: T) => {
      if (gen === this.generation && !this.stopped) fn(...a);
    };
    this.stream = stt.createStream(lang ? { locale: lang.sttLocale } : { candidateLocales: this.autoDetectLocales() }, {
      onReady: guard(() => {
        this.restarts = 0;
        this.hooks.emitStatus(this.paused ? 'idle' : 'listening');
      }),
      onPartial: guard((text, locale) => this.handlePartial(text, this.sourceCode(locale))),
      onFinal: guard((text, locale) => void this.handleFinal(text, this.sourceCode(locale))),
      onError: guard((message, retryable) => {
        console.warn(`[pipeline ${this.hooks.speakerId}]`, message);
        const willRetry = retryable && this.restarts < MAX_RESTARTS;
        this.hooks.emitStatus(
          'error',
          willRetry ? 'Reconnecting to speech service…' : retryable ? 'Speech service unreachable — check the Azure Speech key/region and network. The call itself continues.' : message,
        );
        if (willRetry) {
          const delay = 500 * 2 ** this.restarts++;
          this.restartTimer = setTimeout(() => this.restart(), delay);
        }
      }),
    });
  }

  /**
   * Candidate locales for auto-detect. Azure accepts at most 10, and there are more languages,
   * so the languages the two people read (most likely the ones they speak) go first.
   */
  private autoDetectLocales(): string[] {
    const preferred = [this.hooks.getSpeakerSettings().subtitleLanguage, this.hooks.getListenerSettings().subtitleLanguage];
    const ordered = [...preferred.map((c) => getLanguage(c)).filter((l) => !!l), ...LANGUAGES];
    return [...new Set(ordered.map((l) => l!.sttLocale))].slice(0, MAX_AUTO_DETECT_LANGUAGES);
  }

  /** Translator code for the speaker's source language, or null to auto-detect. */
  private sourceCode(detectedLocale: string | null): string | null {
    const spoken = this.hooks.getSpeakerSettings().spokenLanguage;
    if (spoken !== 'auto') return getLanguage(spoken)?.translatorCode ?? null;
    return detectedLocale ? (languageFromLocale(detectedLocale)?.translatorCode ?? null) : null;
  }

  private targetCode(): string {
    const target = this.hooks.getListenerSettings().subtitleLanguage;
    return getLanguage(target)?.translatorCode ?? 'en';
  }

  private newUtterance(sourceLang: string | null): Utterance {
    return { id: `${this.hooks.speakerId}:${this.generation}:${++this.seq}`, original: '', translated: '', sourceLang, final: false, translatedFrom: '' };
  }

  private emit(u: Utterance) {
    this.hooks.emitCaption({
      id: u.id,
      speakerId: this.hooks.speakerId,
      original: u.original,
      translated: u.translated,
      sourceLang: u.sourceLang,
      targetLang: this.hooks.getListenerSettings().subtitleLanguage,
      final: u.final,
      ts: Date.now(),
    });
  }

  private async translate(text: string, from: string | null): Promise<string> {
    const to = this.targetCode();
    if (from && from === to) return text;
    return translator.translate(text, from, to);
  }

  /** Final sentences: an LLM with conversation context when one is configured, Azure otherwise or if it fails. */
  private async translateFinal(text: string, from: string | null): Promise<string> {
    const to = this.targetCode();
    if (from && from === to) return text;
    const llm = CONTEXTUAL_TRANSLATORS.find((t) => t.isConfigured());
    if (llm) {
      try {
        return await llm.translate(text, from, to, this.context);
      } catch (err) {
        console.warn(`[pipeline] ${llm.name} translation failed, falling back to Azure:`, (err as Error).message);
      }
    }
    return translator.translate(text, from, to);
  }

  private handlePartial(text: string, sourceLang: string | null) {
    if (!this.current || this.current.final) this.current = this.newUtterance(sourceLang);
    const u = this.current;
    u.original = text;
    if (sourceLang) u.sourceLang = sourceLang;
    this.emit(u); // show the original immediately; translation follows
    this.schedulePartialTranslation();
  }

  private schedulePartialTranslation() {
    if (this.partialInFlight || this.partialTimer) return;
    const wait = Math.max(0, PARTIAL_INTERVAL_MS - (Date.now() - this.lastPartialAt));
    this.partialTimer = setTimeout(() => {
      this.partialTimer = null;
      void this.translatePartial();
    }, wait);
  }

  private async translatePartial() {
    const u = this.current;
    if (!u || u.final || u.original === u.translatedFrom) return;
    const text = u.original;
    this.partialInFlight = true;
    this.lastPartialAt = Date.now();
    try {
      const translated = await this.translate(text, u.sourceLang);
      // Drop late results: the utterance may have been finalized meanwhile.
      if (!u.final && !this.stopped) {
        u.translated = translated;
        u.translatedFrom = text;
        this.emit(u);
      }
    } catch (err) {
      console.warn('[pipeline] partial translation failed:', (err as Error).message);
    } finally {
      this.partialInFlight = false;
      // A newer utterance may have started while this request was in flight.
      const c = this.current;
      if (c && !c.final && c.original !== c.translatedFrom && !this.stopped) this.schedulePartialTranslation();
    }
  }

  private async handleFinal(text: string, sourceLang: string | null) {
    const u = this.current && !this.current.final ? this.current : this.newUtterance(sourceLang);
    this.current = u;
    u.final = true;
    u.original = text;
    if (sourceLang) u.sourceLang = sourceLang;
    if (this.partialTimer) {
      clearTimeout(this.partialTimer);
      this.partialTimer = null;
    }
    try {
      u.translated = await this.translateFinal(text, u.sourceLang);
      this.context = [...this.context, { original: text, translated: u.translated }].slice(-CONTEXT_LINES);
    } catch (err) {
      console.warn('[pipeline] final translation failed:', (err as Error).message);
      this.hooks.emitStatus('error', 'Translation failed for one sentence — retrying next one');
      setTimeout(() => !this.stopped && this.hooks.emitStatus('listening'), 2000);
    }
    if (this.stopped) return;
    this.emit(u);

    const listener = this.hooks.getListenerSettings();
    if (listener.voiceTranslation && u.translated && tts.isConfigured()) {
      const voice = getLanguage(listener.subtitleLanguage)?.ttsVoices[listener.voiceGender ?? 'female'];
      if (voice) {
        tts
          .synthesize(u.translated, voice)
          .then((audio) => !this.stopped && this.hooks.emitVoice(u.id, audio))
          .catch((err) => console.warn('[pipeline] TTS failed:', (err as Error).message));
      }
    }
  }

  pushAudio(chunk: Buffer) {
    if (!this.stream || this.stopped || this.paused) return;
    this.stream.write(chunk);
  }

  /** Mic muted / voice playback in progress: stop feeding audio but keep the session warm. */
  setPaused(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    if (this.stream) this.hooks.emitStatus(paused ? 'idle' : 'listening');
  }

  /** Re-open recognition (e.g. after the spoken language changed). */
  restart() {
    if (this.stopped) return;
    const old = this.stream;
    this.stream = null;
    this.current = null;
    void old?.close();
    this.openStream();
  }

  async stop() {
    this.stopped = true;
    this.generation++;
    if (this.partialTimer) clearTimeout(this.partialTimer);
    if (this.restartTimer) clearTimeout(this.restartTimer);
    const s = this.stream;
    this.stream = null;
    await s?.close();
  }
}
