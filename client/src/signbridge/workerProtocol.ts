import type { SignPrediction } from '@shared/signbridge/recognizer';

/** Messages between RecognitionEngine (main thread) and landmarks.worker.ts. */
export type WorkerIn =
  | { type: 'init'; assetBase: string; signLanguage: string; recognizer: string; recognizerOptions?: Record<string, unknown> }
  | { type: 'frame'; bitmap: ImageBitmap; t: number; pose: boolean; measureLight: boolean }
  | { type: 'reset' }
  | { type: 'close' };

export interface RecognizerSummary {
  id: string;
  displayName: string;
  description: string;
  simulated: boolean;
}

export type WorkerErrorCode = 'assets-missing' | 'init-failed' | 'frame-failed';

export type WorkerOut =
  | { type: 'ready'; recognizer: RecognizerSummary; delegate: 'GPU' | 'CPU' }
  | { type: 'unsupported' }
  | { type: 'error'; code: WorkerErrorCode; message: string }
  /** One processed frame: number of hands seen, completed predictions, time spent, mean luminance 0..1 (sampled). */
  | { type: 'result'; t: number; hands: number; predictions: SignPrediction[]; processingMs: number; brightness: number | null };
