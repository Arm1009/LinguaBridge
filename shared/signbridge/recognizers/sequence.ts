/**
 * Adapter for trained sequence classifiers (LSTM, 1D-CNN, Transformer, ...) over keypoint windows.
 *
 * Plug in a model by implementing SequenceClassifier (for example with onnxruntime-web or
 * TensorFlow.js; see docs/sign-bridge.md) and registering a recognizer that wraps it. This class
 * does the model-independent work: per-frame feature vectors, the sliding window, inference
 * stride, and segmentation of a stream of probabilities into discrete signs.
 */
import { CONTROL_END, type LandmarkFrame, type Point3, type SignPrediction, type SignRecognizer } from '../recognizer.ts';

export type FeatureLayout = 'hands' | 'hands+pose';

export interface SequenceModelManifest {
  id: string;
  displayName: string;
  signLanguage: string;
  /** Output labels in model order. */
  labels: string[];
  /** Frames per inference window. */
  windowSize: number;
  featureLayout: FeatureLayout;
  /** Run inference every N frames. */
  stride?: number;
  /** Minimum class probability to accept a sign. */
  threshold?: number;
  /** Consecutive inferences that must agree before a sign is emitted. */
  minAgreeing?: number;
  /** Labels that mean "end of phrase" rather than a sign. */
  endLabels?: string[];
  /** Label the model uses for "no sign / transition", never emitted. */
  backgroundLabel?: string;
}

export interface SequenceClassifier {
  load?(): Promise<void>;
  /** window: windowSize × featureSize values, row-major (frame by frame). Returns one probability per label. */
  predict(window: Float32Array, windowSize: number, featureSize: number): Promise<ArrayLike<number>> | ArrayLike<number>;
  dispose?(): void;
}

const HAND_POINTS = 21;
/** Upper-body pose points: nose, shoulders, elbows, wrists. */
const POSE_POINTS = [0, 11, 12, 13, 14, 15, 16];

export function featureSize(layout: FeatureLayout): number {
  return 2 * HAND_POINTS * 3 + (layout === 'hands+pose' ? POSE_POINTS.length * 3 : 0);
}

/**
 * One frame → feature vector. Each hand is centred on its wrist and scaled by palm length
 * (position/scale invariance); left and right hands go to fixed slots, zeros when absent.
 * Pose points are centred between the shoulders and scaled by shoulder width.
 */
export function frameFeatures(frame: LandmarkFrame, layout: FeatureLayout, out: Float32Array = new Float32Array(featureSize(layout))): Float32Array {
  out.fill(0);
  const a = frame.aspect || 1;
  for (const hand of frame.hands) {
    const slot = hand.handedness === 'Left' ? 0 : 1;
    const pts = hand.landmarks;
    if (pts.length !== HAND_POINTS) continue;
    const w = pts[0]!;
    const m = pts[9]!;
    const scale = Math.hypot((m.x - w.x) * a, m.y - w.y) || 1;
    for (let i = 0; i < HAND_POINTS; i++) {
      const p = pts[i]!;
      const o = slot * HAND_POINTS * 3 + i * 3;
      out[o] = ((p.x - w.x) * a) / scale;
      out[o + 1] = (p.y - w.y) / scale;
      out[o + 2] = ((p.z - w.z) * a) / scale;
    }
  }
  if (layout === 'hands+pose' && frame.pose && frame.pose.length >= 17) {
    const l = frame.pose[11]!;
    const r = frame.pose[12]!;
    const c: Point3 = { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2, z: (l.z + r.z) / 2 };
    const scale = Math.hypot((l.x - r.x) * a, l.y - r.y) || 1;
    POSE_POINTS.forEach((idx, i) => {
      const p = frame.pose![idx]!;
      const o = 2 * HAND_POINTS * 3 + i * 3;
      out[o] = ((p.x - c.x) * a) / scale;
      out[o + 1] = (p.y - c.y) / scale;
      out[o + 2] = ((p.z - c.z) * a) / scale;
    });
  }
  return out;
}

export class SequenceModelRecognizer implements SignRecognizer {
  readonly id: string;
  readonly displayName: string;
  readonly signLanguage: string;
  readonly vocabulary: readonly string[];
  readonly requires: SignRecognizer['requires'];
  readonly simulated = false;
  private size: number;
  private ring: Float32Array;
  private handFlags: Uint8Array;
  private filled = 0;
  private head = 0;
  private sinceInference = 0;
  private agree: { label: number; count: number; probSum: number } | null = null;
  private lastEmitted: number | null = null;
  private emptyFrames = 0;

  constructor(
    private manifest: SequenceModelManifest,
    private classifier: SequenceClassifier,
  ) {
    this.id = manifest.id;
    this.displayName = manifest.displayName;
    this.signLanguage = manifest.signLanguage;
    this.vocabulary = manifest.labels.filter((l) => l !== manifest.backgroundLabel && !manifest.endLabels?.includes(l));
    this.requires = { hands: true, pose: manifest.featureLayout === 'hands+pose', face: false };
    this.size = featureSize(manifest.featureLayout);
    this.ring = new Float32Array(manifest.windowSize * this.size);
    this.handFlags = new Uint8Array(manifest.windowSize);
  }

  async load() {
    await this.classifier.load?.();
  }

  async push(frame: LandmarkFrame): Promise<SignPrediction[]> {
    const { windowSize } = this.manifest;
    frameFeatures(frame, this.manifest.featureLayout, this.ring.subarray(this.head * this.size, (this.head + 1) * this.size));
    this.handFlags[this.head] = frame.hands.length > 0 ? 1 : 0;
    this.head = (this.head + 1) % windowSize;
    this.filled = Math.min(windowSize, this.filled + 1);

    // Hands down for a few frames = release: the same sign may be emitted again afterwards.
    this.emptyFrames = frame.hands.length ? 0 : this.emptyFrames + 1;
    if (this.emptyFrames >= 3) {
      this.lastEmitted = null;
      this.agree = null;
    }

    if (this.filled < windowSize || ++this.sinceInference < (this.manifest.stride ?? 2)) return [];
    this.sinceInference = 0;
    let withHands = 0;
    for (const f of this.handFlags) withHands += f;
    if (withHands < windowSize / 2) return [];

    // Unroll the ring buffer into chronological order.
    const window = new Float32Array(windowSize * this.size);
    window.set(this.ring.subarray(this.head * this.size), 0);
    window.set(this.ring.subarray(0, this.head * this.size), (windowSize - this.head) * this.size);
    const probs = await this.classifier.predict(window, windowSize, this.size);
    return this.segment(probs, frame.t);
  }

  /** Probabilities → a sign once `minAgreeing` consecutive inferences pick the same label above threshold. */
  private segment(probs: ArrayLike<number>, t: number): SignPrediction[] {
    let top = 0;
    for (let i = 1; i < probs.length; i++) if (probs[i]! > probs[top]!) top = i;
    const p = probs[top] ?? 0;
    const label = this.manifest.labels[top];
    if (label === undefined || label === this.manifest.backgroundLabel || p < (this.manifest.threshold ?? 0.6)) {
      this.agree = null;
      return [];
    }
    this.agree = this.agree?.label === top ? { label: top, count: this.agree.count + 1, probSum: this.agree.probSum + p } : { label: top, count: 1, probSum: p };
    if (this.agree.count < (this.manifest.minAgreeing ?? 2) || this.lastEmitted === top) return [];
    this.lastEmitted = top;
    const isEnd = this.manifest.endLabels?.includes(label) ?? false;
    return [{ label: isEnd ? CONTROL_END : label, kind: isEnd ? 'control' : 'sign', confidence: this.agree.probSum / this.agree.count, t }];
  }

  reset() {
    this.filled = this.head = this.sinceInference = this.emptyFrames = 0;
    this.agree = null;
    this.lastEmitted = null;
  }

  dispose() {
    this.classifier.dispose?.();
  }
}
