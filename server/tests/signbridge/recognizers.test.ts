import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyHandshape, extractHandFeatures } from '../../../shared/signbridge/handshape.ts';
import { FingerspellingRecognizer } from '../../../shared/signbridge/recognizers/fingerspelling.ts';
import { ScriptedRecognizer } from '../../../shared/signbridge/recognizers/mock.ts';
import { featureSize, SequenceModelRecognizer } from '../../../shared/signbridge/recognizers/sequence.ts';
import { CONTROL_END, pickRecognizer, recognizersFor, registerRecognizer, type LandmarkFrame, type SignPrediction } from '../../../shared/signbridge/recognizers/index.ts';
import { frame, hold, makeHand, SHAPES } from './helpers/hands.ts';

async function run(rec: { push(f: LandmarkFrame): SignPrediction[] | Promise<SignPrediction[]> }, frames: LandmarkFrame[]) {
  const out: SignPrediction[] = [];
  for (const f of frames) out.push(...(await rec.push(f)));
  return out;
}

test('every supported static handshape is classified (world and image landmarks, with noise)', () => {
  for (const [label, spec] of Object.entries(SHAPES)) {
    for (const world of [true, false]) {
      const hand = makeHand({ ...spec, noise: 0.25, seed: 3 }, { world, aspect: 16 / 9 });
      const m = classifyHandshape(extractHandFeatures(hand, 16 / 9)!);
      assert.equal(m?.label, label, `${label} (world=${world})`);
      assert.ok(m!.confidence >= 0.6, `${label} confidence ${m!.confidence}`);
    }
  }
});

test('an ambiguous handshape is never reported as a confident letter', () => {
  // Fist with the thumb tip equidistant from the index and middle PIP joints: between A and S.
  const clear = classifyHandshape(extractHandFeatures(makeHand(SHAPES.A!))!)!;
  const fist = makeHand(SHAPES.A!);
  const w = fist.world!;
  const ip = w[6]!;
  const mp = w[10]!;
  const axis = { x: mp.x - ip.x, y: mp.y - ip.y, z: mp.z - ip.z };
  const n2 = axis.x ** 2 + axis.y ** 2 + axis.z ** 2;
  const front = { x: 0, y: 0, z: -0.012 }; // 1.2 cm in front of the fingers, minus its component along the axis
  const k = (front.x * axis.x + front.y * axis.y + front.z * axis.z) / n2;
  const tip = { x: (ip.x + mp.x) / 2 + front.x - k * axis.x, y: (ip.y + mp.y) / 2 + front.y - k * axis.y, z: (ip.z + mp.z) / 2 + front.z - k * axis.z };
  const ambiguous = { ...fist, world: w.map((p, i) => (i === 4 ? tip : p)) };
  const m = classifyHandshape(extractHandFeatures(ambiguous)!);
  assert.ok(clear.confidence >= 0.9);
  assert.ok(!m || m.confidence < 0.6, `ambiguous → ${m?.label} with confidence ${m?.confidence}`);
});

test('a handshape outside the vocabulary is not reported as a letter', () => {
  // Middle finger up alone is not an ASL letter.
  const odd = makeHand({ index: 'curled', middle: 'up', ring: 'curled', pinky: 'curled', thumb: 'out' });
  const m = classifyHandshape(extractHandFeatures(odd)!);
  assert.ok(!m || m.confidence < 0.6, `got ${m?.label} ${m?.confidence}`);
});

test('fingerspelling: a held letter is emitted once, after holdMs', async () => {
  const rec = new FingerspellingRecognizer('ase', { holdMs: 300 });
  const out = await run(rec, hold(0, 1500, [makeHand(SHAPES.L!)]));
  assert.equal(out.length, 1);
  assert.equal(out[0]!.label, 'L');
  assert.equal(out[0]!.kind, 'letter');
  assert.ok(out[0]!.t >= 300);
});

test('fingerspelling: a shape flashed shorter than holdMs is not emitted', async () => {
  const rec = new FingerspellingRecognizer('ase', { holdMs: 300 });
  const out = await run(rec, [...hold(0, 150, [makeHand(SHAPES.L!)]), ...hold(150, 600, [])]);
  assert.equal(out.length, 0);
});

test('fingerspelling: H then I spells two letters; the same letter repeats only after a release', async () => {
  const rec = new FingerspellingRecognizer('ase');
  const frames = [
    ...hold(0, 600, [makeHand(SHAPES.H!)]),
    ...hold(600, 600, [makeHand(SHAPES.I!)]),
    ...hold(1200, 400, []), // release
    ...hold(1600, 600, [makeHand(SHAPES.I!)]),
  ];
  assert.deepEqual((await run(rec, frames)).map((p) => p.label), ['H', 'I', 'I']);
});

test('fingerspelling: a one-frame flicker does not split a held letter', async () => {
  const rec = new FingerspellingRecognizer('ase');
  const frames = hold(0, 900, [makeHand(SHAPES.B!)]);
  frames[6] = frame(frames[6]!.t, [makeHand(SHAPES.W!)]);
  assert.deepEqual((await run(rec, frames)).map((p) => p.label), ['B']);
});

test('fingerspelling: two open hands held = END control', async () => {
  const rec = new FingerspellingRecognizer('ase');
  const open = makeHand(SHAPES.OPEN!);
  const out = await run(rec, hold(0, 800, [open, { ...makeHand(SHAPES.OPEN!), handedness: 'Left' }]));
  assert.equal(out.length, 1);
  assert.equal(out[0]!.label, CONTROL_END);
  assert.equal(out[0]!.kind, 'control');
});

test('fingerspelling: one open hand alone is not a letter', async () => {
  const rec = new FingerspellingRecognizer('ase');
  assert.equal((await run(rec, hold(0, 800, [makeHand(SHAPES.OPEN!)]))).length, 0);
});

test('demo recognizer: one scripted item per raise-and-hold, marked simulated', async () => {
  const rec = new ScriptedRecognizer('ase', { holdMs: 300 });
  assert.equal(rec.simulated, true);
  const hand = makeHand(SHAPES.B!);
  const frames = [...hold(0, 500, [hand]), ...hold(500, 400, []), ...hold(900, 500, [hand])];
  const out = await run(rec, frames);
  assert.deepEqual(out.map((p) => p.label), ['HELLO', 'HOW']);
});

test('demo recognizer uses glosses of the sign language (РЖЯ → Russian glosses)', async () => {
  const rec = new ScriptedRecognizer('rsl', { holdMs: 100 });
  const out = await run(rec, hold(0, 300, [makeHand(SHAPES.B!)]));
  assert.equal(out[0]!.label, 'ПРИВЕТ');
});

test('registry: auto picks a real model, mock picks the demo, unsupported languages get none', () => {
  assert.equal(pickRecognizer('ase', 'auto')?.id, 'asl-fingerspelling-rules');
  assert.equal(pickRecognizer('ase', 'mock')?.id, 'demo-scripted');
  assert.equal(pickRecognizer('bfi', 'auto'), null, 'no BSL model yet: never pretend');
  assert.equal(pickRecognizer('rsl', 'mock')?.simulated, true);
  assert.ok(recognizersFor('bfi').every((r) => r.simulated));
});

test('sequence adapter: sliding window → classifier → segmented signs', async () => {
  const labels = ['_bg', 'HELLO', 'THANK-YOU', 'FINISH'];
  let calls = 0;
  type Seen = { windowSize: number; featureSize: number; first: number };
  const seen: Seen[] = [];
  // Fake model: "HELLO" while the right wrist-relative index tip is above the wrist, then "FINISH".
  const classifier = {
    predict(window: Float32Array, windowSize: number, size: number) {
      calls++;
      seen.push({ windowSize, featureSize: size, first: window[0]! });
      return calls < 6 ? [0.05, 0.9, 0.03, 0.02] : [0.05, 0.02, 0.03, 0.9];
    },
  };
  const rec = new SequenceModelRecognizer(
    { id: 'fake', displayName: 'Fake', signLanguage: 'ase', labels, windowSize: 8, featureLayout: 'hands', stride: 1, threshold: 0.6, minAgreeing: 2, endLabels: ['FINISH'], backgroundLabel: '_bg' },
    classifier,
  );
  assert.deepEqual([...rec.vocabulary], ['HELLO', 'THANK-YOU']);
  const out = await run(rec, hold(0, 1200, [makeHand(SHAPES.B!)]));
  const last = seen.at(-1);
  assert.ok(last);
  assert.equal(last.windowSize, 8);
  assert.equal(last.featureSize, featureSize('hands'));
  assert.deepEqual(out.map((p) => `${p.kind}:${p.label}`), ['sign:HELLO', `control:${CONTROL_END}`]);
});

test('sequence adapter: no inference while hands are mostly absent', async () => {
  let calls = 0;
  const rec = new SequenceModelRecognizer(
    { id: 'fake', displayName: 'Fake', signLanguage: 'ase', labels: ['A1'], windowSize: 6, featureLayout: 'hands', stride: 1 },
    { predict: () => (calls++, [1]) },
  );
  await run(rec, hold(0, 1000, []));
  assert.equal(calls, 0);
});

// Keep last: it changes the global registry.
test('registry: a model registered later (customRecognizers.ts) takes over "auto" for its language', () => {
  registerRecognizer({
    id: 'custom-asl-250',
    displayName: 'Custom ASL',
    signLanguages: ['ase'],
    simulated: false,
    description: 'test',
    create: (lang) => new FingerspellingRecognizer(lang),
  });
  assert.equal(pickRecognizer('ase', 'auto')?.id, 'custom-asl-250');
  assert.equal(pickRecognizer('ase', 'asl-fingerspelling-rules')?.id, 'asl-fingerspelling-rules', 'still selectable by id');
  assert.equal(pickRecognizer('bfi', 'auto'), null);
});
