import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsReview, PhraseAssembler, type FinalReason, type Phrase } from '../../../shared/signbridge/phrase.ts';
import { CONTROL_END, type SignPrediction } from '../../../shared/signbridge/recognizer.ts';

function setup(opts: Partial<ConstructorParameters<typeof PhraseAssembler>[1]> = {}) {
  const partials: Phrase[] = [];
  const finals: { phrase: Phrase; reason: FinalReason }[] = [];
  let n = 0;
  const a = new PhraseAssembler({ onPartial: (p) => partials.push(p), onFinal: (phrase, reason) => finals.push({ phrase, reason }) }, { newId: () => `p${++n}`, ...opts });
  return { a, partials, finals };
}
const sign = (label: string, t: number, confidence = 0.9): SignPrediction => ({ label, kind: 'sign', confidence, t });
const letter = (label: string, t: number, confidence = 0.9): SignPrediction => ({ label, kind: 'letter', confidence, t });
const end = (t: number): SignPrediction => ({ label: CONTROL_END, kind: 'control', confidence: 0.95, t });

test('signs accumulate into one phrase and every new token emits a partial', () => {
  const { a, partials, finals } = setup();
  a.push(sign('HELLO', 0));
  a.push(sign('HOW', 400));
  assert.equal(partials.length, 2);
  assert.equal(partials[1]!.gloss, 'HELLO HOW');
  assert.equal(partials[0]!.id, partials[1]!.id, 'partials of one phrase share the id');
  assert.equal(finals.length, 0);
});

test('consecutive letters form one fingerspelled word; a long gap starts a new word', () => {
  const { a, partials } = setup({ wordGapMs: 1000 });
  a.push(sign('HELLO', 0));
  ['A', 'N', 'N', 'A'].forEach((l, i) => a.push(letter(l, 500 + i * 300)));
  assert.equal(partials.at(-1)!.gloss, 'HELLO fs-ANNA');
  a.push(letter('B', 500 + 3 * 300 + 1500));
  assert.equal(partials.at(-1)!.gloss, 'HELLO fs-ANNA fs-B');
});

test('the END gesture finalizes the phrase', () => {
  const { a, finals } = setup();
  a.push(sign('THANK-YOU', 0));
  a.push(end(300));
  assert.equal(finals.length, 1);
  assert.equal(finals[0]!.reason, 'end-sign');
  assert.equal(finals[0]!.phrase.gloss, 'THANK-YOU');
  assert.equal(a.pending, null);
});

test('END without any sign does nothing', () => {
  const { a, finals, partials } = setup();
  a.push(end(0));
  assert.equal(finals.length + partials.length, 0);
});

test('hands down for pauseMs finalizes; hands still up does not', () => {
  const { a, finals } = setup({ pauseMs: 900, idleMs: 5000 });
  a.push(sign('HELLO', 1000));
  a.tick(1500, true);
  a.tick(2500, true);
  assert.equal(finals.length, 0, 'hands visible → still signing');
  a.tick(3000, false);
  assert.equal(finals.length, 0, 'not yet pauseMs since hands were last seen (2500)');
  a.tick(3400, false);
  assert.equal(finals.length, 1);
  assert.equal(finals[0]!.reason, 'pause');
});

test('nothing new for idleMs finalizes even with hands up', () => {
  const { a, finals } = setup({ idleMs: 2000 });
  a.push(sign('YES', 0));
  a.tick(1999, true);
  assert.equal(finals.length, 0);
  a.tick(2000, true);
  assert.equal(finals[0]?.reason, 'idle');
});

test('predictions below dropBelow are ignored as noise', () => {
  const { a, partials } = setup({ dropBelow: 0.3 });
  a.push(sign('MAYBE', 0, 0.29));
  assert.equal(partials.length, 0);
  assert.equal(a.pending, null);
});

test('low-confidence tokens are kept but mark the phrase uncertain (it must be reviewed)', () => {
  const { a, finals } = setup({ uncertainBelow: 0.6 });
  a.push(sign('NAME', 0, 0.52));
  a.push(sign('WHAT', 300, 0.9));
  a.push(end(600));
  const p = finals[0]!.phrase;
  assert.equal(p.gloss, 'NAME(?) WHAT');
  assert.equal(p.uncertain, true);
  assert.equal(p.confidence, 0.52, 'phrase confidence is its weakest token');
  assert.equal(needsReview(p), true);
});

test('a confident phrase does not need review', () => {
  const { a, finals } = setup();
  a.push(sign('HELLO', 0, 0.93));
  a.push(end(300));
  assert.equal(needsReview(finals[0]!.phrase), false);
});

test('a fingerspelled word takes the confidence of its weakest letter', () => {
  const { a, partials } = setup({ uncertainBelow: 0.6 });
  a.push(letter('H', 0, 0.9));
  a.push(letter('I', 300, 0.55));
  const tok = partials.at(-1)!.tokens[0]!;
  assert.equal(tok.text, 'HI');
  assert.equal(tok.confidence, 0.55);
  assert.equal(partials.at(-1)!.gloss, 'fs-HI(?)');
});

test('maxTokens finalizes a long phrase', () => {
  const { a, finals } = setup({ maxTokens: 3 });
  ['A1', 'B1', 'C1', 'D1'].forEach((g, i) => a.push(sign(g, i * 100)));
  assert.equal(finals.length, 1);
  assert.equal(finals[0]!.reason, 'max-length');
  assert.equal(finals[0]!.phrase.tokens.length, 3);
  assert.equal(a.pending?.gloss, 'D1', 'the next sign starts a new phrase');
});

test('flush sends now, reset discards; each phrase gets a new id', () => {
  const { a, finals } = setup();
  a.push(sign('ONE', 0));
  const p1 = a.flush();
  assert.equal(p1?.gloss, 'ONE');
  assert.equal(finals[0]!.reason, 'manual');
  assert.equal(a.flush(), null, 'nothing pending');
  a.push(sign('TWO', 100));
  a.reset();
  assert.equal(a.pending, null);
  a.push(sign('THREE', 200));
  assert.notEqual(a.pending!.id, p1!.id);
});
