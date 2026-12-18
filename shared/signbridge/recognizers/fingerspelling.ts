/**
 * Rule-based recognizer for static ASL fingerspelling letters (plus the static sign I-LOVE-YOU
 * and a two-handed END gesture). It needs no trained model and no dataset, so it works today,
 * but only for a subset of the alphabet; see ASL_HANDSHAPES for what is and is not covered.
 *
 * Temporal logic: a handshape must be held for `holdMs` (and at least `minFrames` frames) before
 * it is emitted, once. The same letter is emitted again only after a release (another shape or
 * no hand for `releaseMs`). Double letters, which signers mark with a small bounce, therefore
 * need a brief release; the phrase can always be corrected by typing.
 */
import { ASL_HANDSHAPES, classifyHandshape, extractHandFeatures, type HandshapeMatch } from '../handshape.ts';
import { CONTROL_END, type HandObservation, type LandmarkFrame, type PredictionKind, type SignPrediction, type SignRecognizer } from '../recognizer.ts';

export interface FingerspellingOptions {
  holdMs: number;
  minFrames: number;
  releaseMs: number;
  endHoldMs: number;
  /** Consecutive frames of a different shape needed before the candidate switches (flicker filter). */
  switchFrames: number;
  minScore: number;
}

export const FINGERSPELLING_DEFAULTS: FingerspellingOptions = {
  holdMs: 300,
  minFrames: 3,
  releaseMs: 250,
  endHoldMs: 500,
  switchFrames: 2,
  minScore: 0.45,
};

interface Candidate {
  label: string;
  kind: PredictionKind;
  since: number;
  lastAt: number;
  frames: number;
  confSum: number;
  emitted: boolean;
}

export class FingerspellingRecognizer implements SignRecognizer {
  readonly id = 'asl-fingerspelling-rules';
  readonly displayName = 'ASL fingerspelling (experimental, rule-based)';
  readonly vocabulary = ASL_HANDSHAPES.filter((t) => t.kind !== 'shape').map((t) => t.label);
  readonly requires = { hands: true, pose: false, face: false };
  readonly simulated = false;
  private opts: FingerspellingOptions;
  private cand: Candidate | null = null;
  private switching: { label: string; frames: number } | null = null;

  constructor(
    readonly signLanguage = 'ase',
    options: Partial<FingerspellingOptions> = {},
  ) {
    this.opts = { ...FINGERSPELLING_DEFAULTS, ...options };
  }

  async load() {}

  private classify(hand: HandObservation, aspect: number): HandshapeMatch | null {
    const f = extractHandFeatures(hand, aspect);
    return f ? classifyHandshape(f, ASL_HANDSHAPES, this.opts.minScore) : null;
  }

  /** The shape seen in this frame: END for two open hands, else the most confident hand's letter/sign. */
  private observe(frame: LandmarkFrame): { label: string; kind: PredictionKind; confidence: number } | null {
    const hands = [...frame.hands].sort((a, b) => b.score - a.score);
    if (!hands.length) return null;
    const matches = hands.slice(0, 2).map((h) => this.classify(h, frame.aspect));
    if (matches.length === 2 && matches[0]?.label === 'OPEN' && matches[1]?.label === 'OPEN') {
      return { label: CONTROL_END, kind: 'control', confidence: Math.min(matches[0].confidence, matches[1].confidence) };
    }
    const m = matches[0];
    if (!m || m.kind === 'shape') return null;
    return { label: m.label, kind: m.kind === 'sign' ? 'sign' : 'letter', confidence: m.confidence };
  }

  push(frame: LandmarkFrame): SignPrediction[] {
    const seen = this.observe(frame);
    const c = this.cand;
    if (!seen) {
      if (c && frame.t - c.lastAt >= this.opts.releaseMs) this.cand = null;
      this.switching = null;
      return [];
    }

    if (c && c.label === seen.label) {
      c.frames++;
      c.confSum += seen.confidence;
      c.lastAt = frame.t;
      this.switching = null;
    } else if (c && frame.t - c.lastAt < this.opts.releaseMs) {
      // A different shape while the current one is still "live": require it to persist (flicker filter).
      this.switching = this.switching?.label === seen.label ? { label: seen.label, frames: this.switching.frames + 1 } : { label: seen.label, frames: 1 };
      if (this.switching.frames < this.opts.switchFrames) return [];
      this.startCandidate(seen, frame.t);
    } else {
      this.startCandidate(seen, frame.t);
    }

    const cur = this.cand!;
    const hold = cur.kind === 'control' ? this.opts.endHoldMs : this.opts.holdMs;
    if (!cur.emitted && cur.frames >= this.opts.minFrames && frame.t - cur.since >= hold) {
      cur.emitted = true;
      return [{ label: cur.label, kind: cur.kind, confidence: cur.confSum / cur.frames, t: frame.t }];
    }
    return [];
  }

  private startCandidate(seen: { label: string; kind: PredictionKind; confidence: number }, t: number) {
    this.cand = { label: seen.label, kind: seen.kind, since: t, lastAt: t, frames: 1, confSum: seen.confidence, emitted: false };
    this.switching = null;
  }

  reset() {
    this.cand = null;
    this.switching = null;
  }

  dispose() {
    this.reset();
  }
}
