/**
 * Synthetic MediaPipe-style hand landmarks for tests.
 *
 * A simple kinematic hand (centimetres; palm facing the camera, fingers pointing up = -y,
 * curling towards the camera = -z) posed by finger flexion and a thumb-tip target. It is a
 * test fixture that follows the same anatomy the rule-based classifier assumes; it is not a
 * substitute for evaluating on real recordings.
 */
import type { HandObservation, LandmarkFrame, Point3 } from '../../../../shared/signbridge/recognizer.ts';

export type FingerState = 'up' | 'curved' | 'curled';
export type ThumbState = 'out' | 'side' | 'over-middle' | 'palm' | 'touch-index' | 'touch-middle' | 'opposed' | 'hold-ring' | 'hold-pinky';
type Finger = 'index' | 'middle' | 'ring' | 'pinky';

export interface HandSpec {
  index: FingerState;
  middle: FingerState;
  ring: FingerState;
  pinky: FingerState;
  thumb: ThumbState;
  splay?: 'together' | 'apart';
  /** In-plane rotation in radians around the wrist (-π/2: fingers point sideways). */
  rotate?: number;
  /** Random jitter per coordinate, in cm. */
  noise?: number;
  seed?: number;
}

const FLEX: Record<FingerState, [number, number, number]> = { up: [0, 5, 3], curved: [25, 45, 30], curled: [85, 100, 65] };
const MCP: Record<Finger, Point3> = { index: { x: -1.9, y: -9, z: 0 }, middle: { x: 0, y: -9.5, z: 0 }, ring: { x: 1.7, y: -9.1, z: 0 }, pinky: { x: 3.2, y: -8.2, z: 0 } };
const SEG: Record<Finger, [number, number, number]> = { index: [4.0, 2.4, 1.9], middle: [4.4, 2.8, 2.0], ring: [4.1, 2.6, 1.9], pinky: [3.2, 1.9, 1.7] };
const SPLAY: Record<'together' | 'apart', Record<Finger, number>> = {
  together: { index: 0.05, middle: 0, ring: -0.03, pinky: -0.08 },
  apart: { index: -0.22, middle: 0.12, ring: 0.3, pinky: 0.45 },
};
const FINGERS: Finger[] = ['index', 'middle', 'ring', 'pinky'];
const rad = (d: number) => (d * Math.PI) / 180;
const add = (a: Point3, b: Point3): Point3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const lerp = (a: Point3, b: Point3, t: number): Point3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 21 points in cm, wrist at the origin. */
export function handPointsCm(spec: HandSpec): Point3[] {
  const pts: Point3[] = new Array(21);
  pts[0] = { x: 0, y: 0, z: 0 };
  const joints: Record<Finger, Point3[]> = {} as Record<Finger, Point3[]>;
  FINGERS.forEach((f, fi) => {
    const a = SPLAY[spec.splay ?? 'together'][f];
    const [mcp, pip, dip] = FLEX[spec[f]];
    const phis = [mcp, mcp + pip, mcp + pip + dip].map(rad);
    let p = MCP[f];
    const chain = [p];
    phis.forEach((phi, k) => {
      const d = { x: Math.sin(a) * Math.cos(phi), y: -Math.cos(a) * Math.cos(phi), z: -Math.sin(phi) };
      const l = SEG[f][k]!;
      p = add(p, { x: d.x * l, y: d.y * l, z: d.z * l });
      chain.push(p);
    });
    joints[f] = chain;
    chain.forEach((q, k) => (pts[5 + fi * 4 + k] = q));
  });

  const tipTarget: Record<ThumbState, Point3> = {
    out: { x: -10.8, y: -7.0, z: -1.5 },
    side: add(joints.index[1]!, { x: -1.3, y: 0.3, z: 0 }),
    'over-middle': add(joints.middle[1]!, { x: 0, y: 0.3, z: -1.2 }),
    palm: add(MCP.ring, { x: 0, y: 0.5, z: -1.5 }),
    'touch-index': add(joints.index[3]!, { x: -0.3, y: 0.2, z: -0.2 }),
    'touch-middle': add(joints.middle[3]!, { x: -0.3, y: 0.2, z: -0.2 }),
    opposed: add(joints.index[3]!, { x: -0.5, y: 4.5, z: 0.5 }),
    'hold-ring': add(joints.ring[3]!, { x: -0.5, y: 0, z: -0.8 }),
    'hold-pinky': add(joints.pinky[3]!, { x: -0.6, y: 0, z: -0.8 }),
  };
  const cmc = { x: -2.6, y: -2.2, z: -0.5 };
  const tip = tipTarget[spec.thumb];
  pts[1] = cmc;
  pts[2] = add(lerp(cmc, tip, 0.4), { x: -0.6, y: 0, z: -0.3 });
  pts[3] = add(lerp(cmc, tip, 0.72), { x: -0.3, y: 0, z: -0.2 });
  pts[4] = tip;

  const rot = spec.rotate ?? 0;
  const rand = mulberry32(spec.seed ?? 1);
  const n = spec.noise ?? 0;
  return pts.map((p) => {
    const x = p.x * Math.cos(rot) - p.y * Math.sin(rot);
    const y = p.x * Math.sin(rot) + p.y * Math.cos(rot);
    const j = () => (n ? (rand() * 2 - 1) * n : 0);
    return { x: x + j(), y: y + j(), z: p.z + j() };
  });
}

/** A HandObservation as MediaPipe would report it. `world: false` omits world landmarks. */
export function makeHand(spec: HandSpec, opts: { aspect?: number; world?: boolean; handedness?: 'Left' | 'Right'; score?: number } = {}): HandObservation {
  const cm = handPointsCm(spec);
  const aspect = opts.aspect ?? 1;
  const k = 0.02; // image fraction per cm
  return {
    handedness: opts.handedness ?? 'Right',
    score: opts.score ?? 0.95,
    landmarks: cm.map((p) => ({ x: 0.5 + (p.x * k) / aspect, y: 0.62 + p.y * k, z: (p.z * k) / aspect })),
    ...(opts.world === false ? {} : { world: cm.map((p) => ({ x: p.x / 100, y: p.y / 100, z: p.z / 100 })) }),
  };
}

/** Handshape specs of the letters/signs the rule-based ASL recognizer supports. */
export const SHAPES: Record<string, HandSpec> = {
  A: { index: 'curled', middle: 'curled', ring: 'curled', pinky: 'curled', thumb: 'side' },
  S: { index: 'curled', middle: 'curled', ring: 'curled', pinky: 'curled', thumb: 'over-middle' },
  B: { index: 'up', middle: 'up', ring: 'up', pinky: 'up', thumb: 'palm' },
  C: { index: 'curved', middle: 'curved', ring: 'curved', pinky: 'curved', thumb: 'opposed' },
  O: { index: 'curved', middle: 'curved', ring: 'curved', pinky: 'curved', thumb: 'touch-index' },
  D: { index: 'up', middle: 'curled', ring: 'curled', pinky: 'curled', thumb: 'touch-middle' },
  F: { index: 'curved', middle: 'up', ring: 'up', pinky: 'up', thumb: 'touch-index', splay: 'apart' },
  I: { index: 'curled', middle: 'curled', ring: 'curled', pinky: 'up', thumb: 'over-middle' },
  L: { index: 'up', middle: 'curled', ring: 'curled', pinky: 'curled', thumb: 'out' },
  Y: { index: 'curled', middle: 'curled', ring: 'curled', pinky: 'up', thumb: 'out' },
  V: { index: 'up', middle: 'up', ring: 'curled', pinky: 'curled', thumb: 'hold-ring', splay: 'apart' },
  U: { index: 'up', middle: 'up', ring: 'curled', pinky: 'curled', thumb: 'hold-ring' },
  H: { index: 'up', middle: 'up', ring: 'curled', pinky: 'curled', thumb: 'hold-ring', rotate: -Math.PI / 2 },
  W: { index: 'up', middle: 'up', ring: 'up', pinky: 'curled', thumb: 'hold-pinky', splay: 'apart' },
  'I-LOVE-YOU': { index: 'up', middle: 'curled', ring: 'curled', pinky: 'up', thumb: 'out' },
  OPEN: { index: 'up', middle: 'up', ring: 'up', pinky: 'up', thumb: 'out', splay: 'apart' },
};

export const frame = (t: number, hands: HandObservation[], aspect = 1): LandmarkFrame => ({ t, hands, pose: null, aspect });

/** Frames at `fps` holding one shape for `ms` milliseconds, starting at t0. */
export function hold(t0: number, ms: number, hands: HandObservation[], fps = 15): LandmarkFrame[] {
  const out: LandmarkFrame[] = [];
  for (let t = t0; t < t0 + ms; t += 1000 / fps) out.push(frame(Math.round(t), hands));
  return out;
}
