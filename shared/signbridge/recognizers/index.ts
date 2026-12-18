/**
 * Built-in recognizers. Importing this module registers them.
 * Your own models are registered in client/src/signbridge/customRecognizers.ts.
 */
import { registerRecognizer } from '../recognizer.ts';
import { FingerspellingRecognizer, type FingerspellingOptions } from './fingerspelling.ts';
import { ScriptedRecognizer, type ScriptedOptions } from './mock.ts';

registerRecognizer({
  id: 'asl-fingerspelling-rules',
  displayName: 'ASL fingerspelling (experimental)',
  signLanguages: ['ase'],
  simulated: false,
  description:
    'Recognizes 14 static ASL fingerspelling letters (A B C D F H I L O S U V W Y) and the sign I-LOVE-YOU from hand shape. ' +
    'No vocabulary of whole signs yet. Hold each letter briefly; hold up two open hands to end a phrase.',
  create: (lang, options) => new FingerspellingRecognizer(lang, options as Partial<FingerspellingOptions> | undefined),
});

registerRecognizer({
  id: 'demo-scripted',
  displayName: 'Demo (simulated)',
  signLanguages: ['*'],
  simulated: true,
  description: 'Does not recognize signs. Each time you raise and hold a hand, the next word of a fixed demo script is "recognized".',
  create: (lang, options) => new ScriptedRecognizer(lang, options as ScriptedOptions | undefined),
});

// Explicit re-exports (not `export *`): shared/ is loaded as CommonJS by tsx in Node, where star re-exports lose their names.
export { CONTROL_END, listRecognizers, pickRecognizer, recognizersFor, registerRecognizer } from '../recognizer.ts';
export type { HandObservation, LandmarkFrame, Point3, PredictionKind, RecognizerInfo, RecognizerRequirements, SignPrediction, SignRecognizer } from '../recognizer.ts';
