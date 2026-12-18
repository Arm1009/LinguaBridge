/**
 * Simulated recognizer for demos and tests. It does NOT recognize signs: every time a hand is
 * raised and held, it emits the next item of a fixed script. The UI labels it as simulated.
 * It lets the whole Sign Bridge flow (phrase assembly, uncertain-result review, translation,
 * captions, TTS) be exercised on two devices before a real model exists.
 */
import { getSignLanguage } from '../../signLanguages.ts';
import { CONTROL_END, type LandmarkFrame, type PredictionKind, type SignPrediction, type SignRecognizer } from '../recognizer.ts';

export interface ScriptItem {
  label: string;
  kind?: PredictionKind;
  confidence: number;
}

const end: ScriptItem = { label: CONTROL_END, kind: 'control', confidence: 0.95 };

/** Default scripts by gloss language. The third phrase contains a deliberately low-confidence sign. */
export const DEMO_SCRIPTS: Record<string, ScriptItem[]> = {
  en: [
    { label: 'HELLO', confidence: 0.93 }, { label: 'HOW', confidence: 0.9 }, { label: 'YOU', confidence: 0.91 }, end,
    { label: 'THANK-YOU', confidence: 0.92 }, end,
    { label: 'NAME', confidence: 0.52 }, { label: 'YOUR', confidence: 0.88 }, { label: 'WHAT', confidence: 0.86 }, end,
  ],
  ru: [
    { label: 'ПРИВЕТ', confidence: 0.93 }, { label: 'ДЕЛА', confidence: 0.9 }, { label: 'КАК', confidence: 0.91 }, end,
    { label: 'СПАСИБО', confidence: 0.92 }, end,
    { label: 'ИМЯ', confidence: 0.52 }, { label: 'ТВОЙ', confidence: 0.88 }, { label: 'КАКОЙ', confidence: 0.86 }, end,
  ],
};

export interface ScriptedOptions {
  script?: ScriptItem[];
  holdMs?: number;
  releaseMs?: number;
}

export class ScriptedRecognizer implements SignRecognizer {
  readonly id = 'demo-scripted';
  readonly displayName = 'Demo (simulated, does not recognize signs)';
  readonly requires = { hands: true, pose: false, face: false };
  readonly simulated = true;
  readonly vocabulary: readonly string[];
  private script: ScriptItem[];
  private holdMs: number;
  private releaseMs: number;
  private index = 0;
  private since: number | null = null;
  private lastPresent = 0;
  private fired = false;

  constructor(
    readonly signLanguage: string,
    options: ScriptedOptions = {},
  ) {
    const gloss = getSignLanguage(signLanguage)?.glossLanguage ?? 'en';
    this.script = options.script ?? DEMO_SCRIPTS[gloss] ?? DEMO_SCRIPTS.en!;
    this.holdMs = options.holdMs ?? 450;
    this.releaseMs = options.releaseMs ?? 250;
    this.vocabulary = [...new Set(this.script.filter((s) => s.kind !== 'control').map((s) => s.label))];
  }

  async load() {}

  push(frame: LandmarkFrame): SignPrediction[] {
    if (frame.hands.length === 0) {
      if (this.since !== null && frame.t - this.lastPresent >= this.releaseMs) {
        this.since = null;
        this.fired = false;
      }
      return [];
    }
    this.lastPresent = frame.t;
    this.since ??= frame.t;
    if (this.fired || frame.t - this.since < this.holdMs || !this.script.length) return [];
    this.fired = true;
    const item = this.script[this.index++ % this.script.length]!;
    return [{ label: item.label, kind: item.kind ?? 'sign', confidence: item.confidence, t: frame.t }];
  }

  reset() {
    this.since = null;
    this.fired = false;
  }

  dispose() {
    this.reset();
  }
}
