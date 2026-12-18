/**
 * Static handshape classification from 21 MediaPipe hand landmarks.
 *
 * Features are rotation- and scale-invariant where possible (joint angles, distances divided by
 * palm length), so the classifier does not depend on how far the signer sits from the camera.
 * Each template is a set of soft constraints; a template's score is the geometric mean of its
 * memberships, so one clearly violated constraint pulls the score down sharply.
 *
 * The thresholds are anatomical estimates, NOT values fitted on a dataset. They need
 * calibration on real recordings from signers before anyone relies on them (see
 * docs/sign-bridge.md, "Open questions").
 */
import type { HandObservation, Point3 } from './recognizer.ts';

// MediaPipe hand landmark indices.
const WRIST = 0;
const THUMB_TIP = 4;
const INDEX = [5, 6, 7, 8] as const; // MCP, PIP, DIP, TIP
const MIDDLE = [9, 10, 11, 12] as const;
const RING = [13, 14, 15, 16] as const;
const PINKY = [17, 18, 19, 20] as const;
const FINGERS = [INDEX, MIDDLE, RING, PINKY] as const;

export interface HandFeatures {
  /** Extension of index, middle, ring, pinky: 1 = straight, ~0.5 = curved, 0 = curled into the palm. */
  ext: [number, number, number, number];
  /** Thumb tip to index MCP, / palm. Large when the thumb sticks out (L, Y). */
  thumbOut: number;
  thumbToIndexTip: number;
  thumbToMiddleTip: number;
  thumbToIndexPip: number;
  thumbToMiddlePip: number;
  thumbToRingMcp: number;
  /** Index tip to middle tip, / palm. Separates V (spread) from U/H (together). */
  spreadIM: number;
  /** |dy| / (|dx| + |dy|) of the index finger in the image plane: 1 = pointing up/down, 0 = sideways. */
  indexVertical: number;
}

const sub = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len = (v: Point3) => Math.hypot(v.x, v.y, v.z);
const dist = (a: Point3, b: Point3) => len(sub(a, b));

/** Angle in degrees between two vectors (0 = same direction). */
function angleDeg(a: Point3, b: Point3): number {
  const la = len(a);
  const lb = len(b);
  if (la === 0 || lb === 0) return 0;
  const cos = (a.x * b.x + a.y * b.y + a.z * b.z) / (la * lb);
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** 0 below a, 1 above b, linear in between. */
export const ramp = (v: number, a: number, b: number) => clamp01((v - a) / (b - a));

/** Isotropic 3D points: world landmarks when present, else normalized ones with x and z scaled by the aspect ratio. */
function isotropicPoints(hand: HandObservation, aspect: number): Point3[] {
  if (hand.world && hand.world.length === 21) return hand.world;
  return hand.landmarks.map((p) => ({ x: p.x * aspect, y: p.y, z: p.z * aspect }));
}

export function extractHandFeatures(hand: HandObservation, aspect = 1): HandFeatures | null {
  if (hand.landmarks.length !== 21) return null;
  const p = isotropicPoints(hand, aspect);
  const palm = dist(p[WRIST]!, p[MIDDLE[0]]!);
  if (!(palm > 0)) return null;

  const ext = FINGERS.map(([mcp, pip, dip, tip]) => {
    const bend = angleDeg(sub(p[pip]!, p[mcp]!), sub(p[dip]!, p[pip]!)) + angleDeg(sub(p[dip]!, p[pip]!), sub(p[tip]!, p[dip]!));
    return 1 - ramp(bend, 25, 120);
  }) as HandFeatures['ext'];

  const tt = p[THUMB_TIP]!;
  const n = (v: number) => v / palm;
  // Orientation uses image coordinates (the direction the viewer sees), corrected for aspect.
  const im = hand.landmarks;
  const dx = Math.abs((im[INDEX[3]]!.x - im[INDEX[0]]!.x) * aspect);
  const dy = Math.abs(im[INDEX[3]]!.y - im[INDEX[0]]!.y);

  return {
    ext,
    thumbOut: n(dist(tt, p[INDEX[0]]!)),
    thumbToIndexTip: n(dist(tt, p[INDEX[3]]!)),
    thumbToMiddleTip: n(dist(tt, p[MIDDLE[3]]!)),
    thumbToIndexPip: n(dist(tt, p[INDEX[1]]!)),
    thumbToMiddlePip: n(dist(tt, p[MIDDLE[1]]!)),
    thumbToRingMcp: n(dist(tt, p[RING[0]]!)),
    spreadIM: n(dist(p[INDEX[3]]!, p[MIDDLE[3]]!)),
    indexVertical: dx + dy > 0 ? dy / (dx + dy) : 0.5,
  };
}

// ── Memberships ───────────────────────────────────────────────────────────
const up = (e: number) => ramp(e, 0.55, 0.8);
const down = (e: number) => 1 - ramp(e, 0.25, 0.45);
const curved = (e: number) => ramp(e, 0.2, 0.35) * (1 - ramp(e, 0.7, 0.85));
const notStraight = (e: number) => 1 - ramp(e, 0.65, 0.85);
const thumbOutM = (f: HandFeatures) => ramp(f.thumbOut, 0.7, 0.85);
const thumbTucked = (f: HandFeatures) => 1 - ramp(f.thumbOut, 0.65, 0.8);
const touching = (d: number) => 1 - ramp(d, 0.18, 0.32);
const together = (f: HandFeatures) => 1 - ramp(f.spreadIM, 0.26, 0.36);
const spread = (f: HandFeatures) => ramp(f.spreadIM, 0.3, 0.42);
/** A: thumb rests along the side of the index finger (closer to the index than to the middle finger). */
const thumbAlongIndex = (f: HandFeatures) => ramp(f.thumbToMiddlePip - f.thumbToIndexPip, 0.02, 0.1);
/** S: thumb wraps across the front of the curled fingers. Symmetric to A with a dead zone, so a thumb in between matches neither well. */
const thumbAcrossFingers = (f: HandFeatures) => ramp(f.thumbToIndexPip - f.thumbToMiddlePip, 0.02, 0.1);
/** B: thumb folded across the palm. */
const thumbOnPalm = (f: HandFeatures) => 1 - ramp(f.thumbToRingMcp, 0.35, 0.55);

export type HandshapeKind = 'letter' | 'sign' | 'shape';

export interface HandshapeTemplate {
  label: string;
  /** letter: fingerspelling letter; sign: a static whole-word sign; shape: internal (not emitted on its own). */
  kind: HandshapeKind;
  constraints: (f: HandFeatures) => number[];
}

/**
 * ASL handshapes that are static and distinguishable from the hand alone.
 * Not included: J and Z (movement), and E, G, K, M, N, P, Q, R, T, X (they depend on subtle thumb
 * placement or palm orientation that this rule set cannot separate reliably).
 */
export const ASL_HANDSHAPES: HandshapeTemplate[] = [
  { label: 'A', kind: 'letter', constraints: (f) => [down(f.ext[0]), down(f.ext[1]), down(f.ext[2]), down(f.ext[3]), thumbTucked(f), thumbAlongIndex(f)] },
  { label: 'S', kind: 'letter', constraints: (f) => [down(f.ext[0]), down(f.ext[1]), down(f.ext[2]), down(f.ext[3]), thumbTucked(f), thumbAcrossFingers(f)] },
  { label: 'B', kind: 'letter', constraints: (f) => [up(f.ext[0]), up(f.ext[1]), up(f.ext[2]), up(f.ext[3]), thumbOnPalm(f), together(f)] },
  {
    label: 'C',
    kind: 'letter',
    constraints: (f) => [curved(f.ext[0]), curved(f.ext[1]), curved(f.ext[2]), curved(f.ext[3]), ramp(f.thumbToIndexTip, 0.3, 0.4) * (1 - ramp(f.thumbToIndexTip, 0.9, 1.1))],
  },
  { label: 'O', kind: 'letter', constraints: (f) => [notStraight(f.ext[0]), notStraight(f.ext[1]), touching(f.thumbToIndexTip), 1 - ramp(f.thumbToMiddleTip, 0.3, 0.45)] },
  { label: 'D', kind: 'letter', constraints: (f) => [up(f.ext[0]), down(f.ext[1]), down(f.ext[2]), down(f.ext[3]), touching(f.thumbToMiddleTip)] },
  { label: 'F', kind: 'letter', constraints: (f) => [notStraight(f.ext[0]), up(f.ext[1]), up(f.ext[2]), up(f.ext[3]), touching(f.thumbToIndexTip)] },
  { label: 'I', kind: 'letter', constraints: (f) => [down(f.ext[0]), down(f.ext[1]), down(f.ext[2]), up(f.ext[3]), thumbTucked(f)] },
  { label: 'L', kind: 'letter', constraints: (f) => [up(f.ext[0]), down(f.ext[1]), down(f.ext[2]), down(f.ext[3]), thumbOutM(f)] },
  { label: 'Y', kind: 'letter', constraints: (f) => [down(f.ext[0]), down(f.ext[1]), down(f.ext[2]), up(f.ext[3]), thumbOutM(f)] },
  { label: 'V', kind: 'letter', constraints: (f) => [up(f.ext[0]), up(f.ext[1]), down(f.ext[2]), down(f.ext[3]), spread(f), thumbTucked(f)] },
  { label: 'U', kind: 'letter', constraints: (f) => [up(f.ext[0]), up(f.ext[1]), down(f.ext[2]), down(f.ext[3]), together(f), thumbTucked(f), ramp(f.indexVertical, 0.55, 0.7)] },
  { label: 'H', kind: 'letter', constraints: (f) => [up(f.ext[0]), up(f.ext[1]), down(f.ext[2]), down(f.ext[3]), together(f), thumbTucked(f), 1 - ramp(f.indexVertical, 0.3, 0.45)] },
  { label: 'W', kind: 'letter', constraints: (f) => [up(f.ext[0]), up(f.ext[1]), up(f.ext[2]), down(f.ext[3]), thumbTucked(f)] },
  { label: 'I-LOVE-YOU', kind: 'sign', constraints: (f) => [up(f.ext[0]), down(f.ext[1]), down(f.ext[2]), up(f.ext[3]), thumbOutM(f)] },
  /** Open "5" hand. Two of them held together end a phrase (like the ASL sign FINISH). */
  { label: 'OPEN', kind: 'shape', constraints: (f) => [up(f.ext[0]), up(f.ext[1]), up(f.ext[2]), up(f.ext[3]), thumbOutM(f)] },
];

/** Geometric mean with a small floor, so one violated constraint dominates but never yields NaN. */
export function templateScore(memberships: number[]): number {
  if (!memberships.length) return 0;
  let logSum = 0;
  for (const m of memberships) logSum += Math.log(0.02 + 0.98 * clamp01(m));
  return Math.exp(logSum / memberships.length);
}

export interface HandshapeMatch {
  label: string;
  kind: HandshapeKind;
  /** Template score, scaled down when the runner-up is close (an ambiguous shape is an uncertain one). */
  confidence: number;
  score: number;
  runnerUp: { label: string; score: number } | null;
}

export function classifyHandshape(features: HandFeatures, templates: HandshapeTemplate[] = ASL_HANDSHAPES, minScore = 0.45): HandshapeMatch | null {
  let best: { t: HandshapeTemplate; s: number } | null = null;
  let second: { t: HandshapeTemplate; s: number } | null = null;
  for (const t of templates) {
    const s = templateScore(t.constraints(features));
    if (!best || s > best.s) {
      second = best;
      best = { t, s };
    } else if (!second || s > second.s) {
      second = { t, s };
    }
  }
  if (!best || best.s < minScore) return null;
  const margin = best.s - (second?.s ?? 0);
  return {
    label: best.t.label,
    kind: best.t.kind,
    score: best.s,
    confidence: best.s * (0.6 + 0.4 * ramp(margin, 0, 0.3)),
    runnerUp: second ? { label: second.t.label, score: second.s } : null,
  };
}
