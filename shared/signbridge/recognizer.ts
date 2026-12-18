/**
 * The contract every sign recognition model implements.
 *
 * A recognizer receives one LandmarkFrame per processed camera frame (keypoints already
 * extracted by MediaPipe on the user's device) and returns zero or more predictions when it
 * has recognized a complete sign, letter or control gesture. It never sees pixels, so a
 * recognizer that runs on a server would only ever receive keypoints, never video.
 *
 * Recognizers run inside the landmarks Web Worker (client/src/signbridge/landmarks.worker.ts)
 * and in Node tests. They must not touch the DOM.
 */

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

export interface HandObservation {
  /** The signer's hand, as reported by MediaPipe for an unmirrored camera image. */
  handedness: 'Left' | 'Right' | 'Unknown';
  /** Hand presence score 0..1. */
  score: number;
  /** 21 landmarks; x and y normalized to the image (0..1), z relative depth on the scale of x. */
  landmarks: Point3[];
  /** The same 21 landmarks in metres, centred on the hand (rotation-correct 3D), when available. */
  world?: Point3[];
}

export interface LandmarkFrame {
  /** Capture time in milliseconds (monotonic clock). */
  t: number;
  hands: HandObservation[];
  /** 33 pose landmarks (image-normalized) when the recognizer asked for pose, otherwise null. */
  pose: Point3[] | null;
  /** Image width / height, to undo the anisotropy of normalized coordinates. */
  aspect: number;
}

export type PredictionKind = 'sign' | 'letter' | 'control';

export interface SignPrediction {
  /** Gloss of the sign (e.g. "HELLO"), a single letter for fingerspelling, or a control label. */
  label: string;
  kind: PredictionKind;
  /** 0..1. Calibrated as well as the model allows; the UI never presents low values as fact. */
  confidence: number;
  /** Time of the frame that completed the prediction (same clock as LandmarkFrame.t). */
  t: number;
  alternatives?: { label: string; confidence: number }[];
}

/** Control label: the signer explicitly ends the phrase. */
export const CONTROL_END = 'END';

export interface RecognizerRequirements {
  hands: boolean;
  pose: boolean;
  face: boolean;
}

export interface SignRecognizer {
  readonly id: string;
  readonly displayName: string;
  readonly signLanguage: string;
  /** Labels this recognizer can output (signs and letters), for documentation and the UI. */
  readonly vocabulary: readonly string[];
  readonly requires: RecognizerRequirements;
  /** True when the recognizer does not actually recognize signs (demo/test). The UI must say so. */
  readonly simulated: boolean;
  load(): Promise<void>;
  push(frame: LandmarkFrame): Promise<SignPrediction[]> | SignPrediction[];
  reset(): void;
  dispose(): void;
}

export interface RecognizerInfo {
  id: string;
  displayName: string;
  /** ISO 639-3 sign language codes, or ['*'] for language-independent recognizers. */
  signLanguages: string[];
  simulated: boolean;
  /** Short honest description of what it can and cannot do, shown in the UI. */
  description: string;
  create(signLanguage: string, options?: Record<string, unknown>): SignRecognizer;
}

const registry = new Map<string, RecognizerInfo>();

/** Register a recognizer factory. Registering the same id again replaces it. */
export function registerRecognizer(info: RecognizerInfo): void {
  registry.set(info.id, info);
}

export function listRecognizers(): RecognizerInfo[] {
  return [...registry.values()];
}

export function recognizersFor(signLanguage: string): RecognizerInfo[] {
  return listRecognizers().filter((r) => r.signLanguages.includes(signLanguage) || r.signLanguages.includes('*'));
}

/**
 * Choose the recognizer to run.
 *   preference 'auto': the first real (non-simulated) recognizer for the sign language, or null.
 *   preference 'mock': the simulated demo recognizer.
 *   any other value:  that recognizer id, if it supports the sign language.
 */
export function pickRecognizer(signLanguage: string, preference = 'auto'): RecognizerInfo | null {
  const candidates = recognizersFor(signLanguage);
  // Later registrations win, so models registered in customRecognizers.ts take over from the built-in ones.
  if (preference === 'auto') return [...candidates].reverse().find((r) => !r.simulated) ?? null;
  if (preference === 'mock') return candidates.find((r) => r.simulated) ?? null;
  return candidates.find((r) => r.id === preference) ?? null;
}
