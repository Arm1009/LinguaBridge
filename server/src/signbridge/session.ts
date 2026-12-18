/**
 * SignSession: the server side of one signer in one call (the Sign Bridge counterpart of
 * SpeakerPipeline). It receives only text from the signer's device: recognized glosses or typed
 * messages. It never receives video or keypoints.
 *
 *   sign.partial → relayed at once (tentative), then a throttled fast draft translation
 *   sign.final   → sentence composition / translation → sign.final + caption to both
 *                  participants, and optional TTS for the listener
 */
import { getLanguage } from '../../../shared/languages.ts';
import { getSignLanguage } from '../../../shared/signLanguages.ts';
import { glossToPlainText } from '../../../shared/signbridge/gloss.ts';
import { serverSignId, type BridgeEvent, type ClientSignEvent } from '../../../shared/signbridge/events.ts';
import type { Caption, CallSettings } from '../../../shared/protocol.ts';
import type { ContextLine } from '../translation/contextual.ts';
import type { TextToSpeechProvider } from '../translation/types.ts';
import type { ComposeResult, SignComposer } from './composer.ts';

const CONTEXT_LINES = 6;
const MAX_REMEMBERED_FINALS = 200;

export interface SignSessionHooks {
  speakerId: string;
  getSpeakerSettings(): CallSettings;
  getListenerSettings(): CallSettings;
  /** To both participants: the signer sees what the other side was shown. */
  emitBridge(ev: BridgeEvent): void;
  /** To both participants, so the regular subtitle overlay and transcript show signed phrases too. */
  emitCaption(c: Caption): void;
  /** To the listener only. */
  emitVoice(captionId: string, audio: Buffer): void;
}

export interface SignSessionDeps {
  composer: SignComposer;
  tts: TextToSpeechProvider;
  now?: () => number;
  partialIntervalMs?: number;
  log?: (message: string) => void;
}

interface PartialState {
  event: ClientSignEvent;
  /** Gloss the current draft was made from. */
  draftedFrom: string;
  draft: ComposeResult | null;
  timer: NodeJS.Timeout | null;
  inFlight: boolean;
  lastDraftAt: number;
}

export class SignSession {
  private partials = new Map<string, PartialState>();
  private finalized = new Set<string>();
  private context: ContextLine[] = [];
  private finals: Promise<void> = Promise.resolve();
  private stopped = false;
  private now: () => number;
  private log: (m: string) => void;

  constructor(
    private hooks: SignSessionHooks,
    private deps: SignSessionDeps,
  ) {
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? ((m) => console.warn(`[sign-bridge ${hooks.speakerId}] ${m}`));
  }

  /** Resolves when every final received so far has been delivered (used by tests). */
  idle(): Promise<void> {
    return this.finals;
  }

  handle(ev: ClientSignEvent): void {
    if (this.stopped) return;
    const id = serverSignId(this.hooks.speakerId, ev.id);
    if (this.finalized.has(id)) return; // late partial after final/withdrawal
    if (ev.type === 'sign.final') {
      this.remember(id);
      this.dropPartial(id);
      // Finals are processed in order, so captions and voice keep the signer's order.
      this.finals = this.finals.then(() => this.deliverFinal(id, ev)).catch((err) => this.log(`final failed: ${(err as Error).message}`));
      return;
    }
    if (ev.source === 'typed') return; // typed messages are sent whole, as finals
    if (!ev.text) {
      // The signer discarded the tentative phrase: withdraw it on both sides.
      this.remember(id);
      this.dropPartial(id);
      this.hooks.emitBridge(this.event('sign.partial', id, ev, { text: '', lang: ev.lang, original: null }));
      return;
    }
    const st = this.partials.get(id) ?? { event: ev, draftedFrom: '', draft: null, timer: null, inFlight: false, lastDraftAt: 0 };
    st.event = ev;
    this.partials.set(id, st);
    // Show the newest gloss at once; the translation catches up (pending).
    this.hooks.emitBridge(
      this.event('sign.partial', id, ev, st.draft ? { text: st.draft.text, lang: st.draft.lang, original: { lang: ev.lang, text: ev.text }, pending: true } : { text: ev.text, lang: ev.lang, original: null, pending: true }),
    );
    this.scheduleDraft(id, st);
  }

  stop(): void {
    this.stopped = true;
    for (const id of [...this.partials.keys()]) this.dropPartial(id);
  }

  private event(type: BridgeEvent['type'], id: string, ev: ClientSignEvent, body: Pick<BridgeEvent, 'text' | 'lang' | 'original'> & Partial<BridgeEvent>): BridgeEvent {
    return {
      type,
      id,
      speakerId: this.hooks.speakerId,
      confidence: ev.confidence,
      timestamp: this.now(),
      source: ev.source,
      ...(ev.uncertain ? { uncertain: true } : {}),
      ...body,
    };
  }

  private remember(id: string) {
    this.finalized.add(id);
    if (this.finalized.size > MAX_REMEMBERED_FINALS) this.finalized.delete(this.finalized.values().next().value!);
  }

  private dropPartial(id: string) {
    const st = this.partials.get(id);
    if (st?.timer) clearTimeout(st.timer);
    this.partials.delete(id);
  }

  private scheduleDraft(id: string, st: PartialState) {
    if (st.inFlight || st.timer) return;
    const wait = Math.max(0, (this.deps.partialIntervalMs ?? 350) - (this.now() - st.lastDraftAt));
    st.timer = setTimeout(() => {
      st.timer = null;
      void this.runDraft(id, st);
    }, wait);
  }

  private async runDraft(id: string, st: PartialState) {
    const ev = st.event;
    if (ev.text === st.draftedFrom || this.partials.get(id) !== st) return;
    st.inFlight = true;
    st.lastDraftAt = this.now();
    try {
      const draft = await this.deps.composer.draft(ev.text, ev.lang, this.hooks.getListenerSettings().subtitleLanguage);
      // Drop late drafts: the phrase may have been finalized or withdrawn meanwhile.
      if (this.stopped || this.partials.get(id) !== st || !draft.text) return;
      st.draft = draft;
      st.draftedFrom = ev.text;
      const latest = st.event;
      this.hooks.emitBridge(
        this.event('sign.partial', id, latest, { text: draft.text, lang: draft.lang, original: { lang: latest.lang, text: latest.text }, ...(latest.text !== ev.text ? { pending: true } : {}) }),
      );
    } catch (err) {
      this.log(`draft translation failed: ${(err as Error).message}`);
    } finally {
      st.inFlight = false;
      if (!this.stopped && this.partials.get(id) === st && st.event.text !== st.draftedFrom) this.scheduleDraft(id, st);
    }
  }

  private async deliverFinal(id: string, ev: ClientSignEvent) {
    if (this.stopped) return;
    const listener = this.hooks.getListenerSettings();
    const target = listener.subtitleLanguage;
    let result: ComposeResult;
    try {
      result = ev.source === 'typed' ? await this.deps.composer.translateTyped(ev.text, ev.lang, target, this.context) : await this.deps.composer.compose(ev.text, ev.lang, target, this.context);
    } catch (err) {
      this.log(`could not compose/translate: ${(err as Error).message}`);
      result = ev.source === 'typed' ? { text: ev.text, lang: ev.lang, via: 'untranslated' } : { text: glossToPlainText(ev.text), lang: getSignLanguage(ev.lang)?.glossLanguage ?? 'en', via: 'untranslated' };
    }
    if (this.stopped) return;
    this.context = [...this.context, { original: ev.text, translated: result.text }].slice(-CONTEXT_LINES);

    const sourceAppLang = ev.source === 'typed' ? ev.lang : (getSignLanguage(ev.lang)?.glossLanguage ?? null);
    const changed = result.text !== ev.text || result.lang !== ev.lang;
    this.hooks.emitBridge(this.event('sign.final', id, ev, { text: result.text, lang: result.lang, original: changed ? { lang: ev.lang, text: ev.text } : null }));
    this.hooks.emitCaption({
      id,
      speakerId: this.hooks.speakerId,
      original: ev.text,
      translated: result.text,
      sourceLang: sourceAppLang ? (getLanguage(sourceAppLang)?.translatorCode ?? null) : null,
      targetLang: result.lang,
      final: true,
      ts: this.now(),
    });

    if (listener.voiceTranslation && result.lang === target && result.text && this.deps.tts.isConfigured()) {
      const voice = getLanguage(target)?.ttsVoices[listener.voiceGender ?? 'female'];
      if (voice) {
        this.deps.tts
          .synthesize(result.text, voice)
          .then((audio) => !this.stopped && this.hooks.emitVoice(id, audio))
          .catch((err) => this.log(`TTS failed: ${(err as Error).message}`));
      }
    }
  }
}
