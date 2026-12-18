/**
 * Register your own sign recognition models here. This module is loaded inside the recognition
 * Web Worker, next to the built-in recognizers (shared/signbridge/recognizers/index.ts).
 *
 * Example: a trained ASL model exported to ONNX that classifies 32-frame keypoint windows
 * (install onnxruntime-web first; see docs/sign-bridge.md, "Plugging in your own model"):
 *
 *   import * as ort from 'onnxruntime-web';
 *   import { registerRecognizer } from '@shared/signbridge/recognizers';
 *   import { SequenceModelRecognizer, type SequenceModelManifest } from '@shared/signbridge/recognizers/sequence';
 *
 *   const manifest: SequenceModelManifest = {
 *     id: 'asl-250', displayName: 'ASL 250 signs', signLanguage: 'ase',
 *     labels: [...], windowSize: 32, featureLayout: 'hands+pose', threshold: 0.6, endLabels: ['FINISH'],
 *   };
 *   registerRecognizer({
 *     id: manifest.id, displayName: manifest.displayName, signLanguages: ['ase'], simulated: false,
 *     description: '250 common ASL signs (trained on …)',
 *     create: () => {
 *       let session: ort.InferenceSession;
 *       return new SequenceModelRecognizer(manifest, {
 *         async load() { session = await ort.InferenceSession.create('/models/asl-250.onnx'); },
 *         async predict(window, frames, size) {
 *           const out = await session.run({ input: new ort.Tensor('float32', window, [1, frames, size]) });
 *           return out.probabilities.data as Float32Array;
 *         },
 *       });
 *     },
 *   });
 */
export {};
