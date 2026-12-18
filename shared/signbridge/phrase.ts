/**
 * PhraseAssembler: turns a stream of recognized signs and letters into phrases.
 *
 *   - Consecutive letters form one fingerspelled word; a gap longer than `wordGapMs` starts a new word.
 *   - A phrase ends on the END control gesture, when the hands have been down for `pauseMs`,
 *     when nothing new was recognized for `idleMs` (hands still up), at `maxTokens`, or on demand.
 *   - Predictions below `dropBelow` are treated as noise and ignored. Tokens below `uncertainBelow`
 *     are kept but marked uncertain, and so is the phrase: the UI asks the signer to confirm or
 *     correct it instead of sending it as fact.
 *
 * Pure logic with an injectable clock (timestamps come from the frames), so it is unit-tested in Node.
 */
import { formatGloss, type GlossTokenKind } from './gloss.ts';
import { CONTROL_END, type SignPrediction } from './recognizer.ts';

export interface PhraseToken {
  text: string;
  kind: GlossTokenKind;
  /** Lowest confidence among the predictions that make up this token. */
  confidence: number;
  uncertain: boolean;
  startedAt: number;
  endedAt: number;
}

export interface Phrase {
  id: string;
  tokens: PhraseToken[];
  /** Gloss notation, e.g. "HELLO fs-ANNA NAME(?)". */
  gloss: string;
  /** Lowest token confidence (a phrase is as reliable as its weakest sign). */
  confidence: number;
  uncertain: boolean;
  startedAt: number;
  updatedAt: number;
}

export type FinalReason = 'end-sign' | 'pause' | 'idle' | 'max-length' | 'manual';

export interface PhraseAssemblerOptions {
  pauseMs: number;
  idleMs: number;
  wordGapMs: number;
  uncertainBelow: number;
  dropBelow: number;
  maxTokens: number;
  newId: () => string;
}

export interface PhraseListener {
  onPartial(phrase: Phrase): void;
  onFinal(phrase: Phrase, reason: FinalReason): void;
}

let counter = 0;
export function defaultPhraseId(): string {
  counter = (counter + 1) % 1_000_000;
  return `p${Date.now().toString(36)}${counter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export const PHRASE_DEFAULTS: PhraseAssemblerOptions = {
  pauseMs: 900,
  idleMs: 2500,
  wordGapMs: 1200,
  uncertainBelow: 0.6,
  dropBelow: 0.3,
  maxTokens: 20,
  newId: defaultPhraseId,
};

interface Current {
  id: string;
  tokens: PhraseToken[];
  startedAt: number;
  lastTokenAt: number;
  lastHandsAt: number;
}

export class PhraseAssembler {
  readonly options: PhraseAssemblerOptions;
  private current: Current | null = null;

  constructor(
    private listener: PhraseListener,
    options: Partial<PhraseAssemblerOptions> = {},
  ) {
    this.options = { ...PHRASE_DEFAULTS, ...options };
  }

  get pending(): Phrase | null {
    return this.current ? this.snapshot(this.current) : null;
  }

  push(pred: SignPrediction): void {
    const o = this.options;
    if (!(pred.confidence >= o.dropBelow)) return;
    if (pred.kind === 'control') {
      if (pred.label === CONTROL_END && this.current?.tokens.length) this.finalize('end-sign');
      return;
    }
    const cur = (this.current ??= { id: o.newId(), tokens: [], startedAt: pred.t, lastTokenAt: pred.t, lastHandsAt: pred.t });
    const last = cur.tokens[cur.tokens.length - 1];
    if (pred.kind === 'letter' && last?.kind === 'fingerspelled' && pred.t - last.endedAt <= o.wordGapMs) {
      last.text += pred.label;
      last.confidence = Math.min(last.confidence, pred.confidence);
      last.uncertain = last.confidence < o.uncertainBelow;
      last.endedAt = pred.t;
    } else {
      cur.tokens.push({
        text: pred.label,
        kind: pred.kind === 'letter' ? 'fingerspelled' : 'sign',
        confidence: pred.confidence,
        uncertain: pred.confidence < o.uncertainBelow,
        startedAt: pred.t,
        endedAt: pred.t,
      });
    }
    cur.lastTokenAt = cur.lastHandsAt = pred.t;
    if (cur.tokens.length >= o.maxTokens) this.finalize('max-length');
    else this.listener.onPartial(this.snapshot(cur));
  }

  /** Call regularly (every processed frame, and on a timer when frames stop). */
  tick(now: number, handsVisible: boolean): void {
    const cur = this.current;
    if (!cur) return;
    if (handsVisible) cur.lastHandsAt = now;
    const quietFor = now - Math.max(cur.lastHandsAt, cur.lastTokenAt);
    if (!handsVisible && quietFor >= this.options.pauseMs) this.finalize('pause');
    else if (now - cur.lastTokenAt >= this.options.idleMs) this.finalize('idle');
  }

  /** End the current phrase now (e.g. the signer pressed "Send"). Returns it, or null if empty. */
  flush(reason: FinalReason = 'manual'): Phrase | null {
    return this.current?.tokens.length ? this.finalize(reason) : null;
  }

  /** Drop the phrase in progress without emitting it. */
  reset(): void {
    this.current = null;
  }

  private finalize(reason: FinalReason): Phrase {
    const phrase = this.snapshot(this.current!);
    this.current = null;
    this.listener.onFinal(phrase, reason);
    return phrase;
  }

  private snapshot(cur: Current): Phrase {
    const tokens = cur.tokens.map((t) => ({ ...t }));
    const confidence = tokens.length ? Math.min(...tokens.map((t) => t.confidence)) : 0;
    return {
      id: cur.id,
      tokens,
      gloss: formatGloss(tokens),
      confidence,
      uncertain: tokens.some((t) => t.uncertain),
      startedAt: cur.startedAt,
      updatedAt: cur.lastTokenAt,
    };
  }
}

/** An uncertain phrase is never sent as fact: the signer confirms, corrects or discards it first. */
export function needsReview(phrase: Pick<Phrase, 'uncertain'>): boolean {
  return phrase.uncertain;
}
