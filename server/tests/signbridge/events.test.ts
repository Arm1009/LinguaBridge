import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BRIDGE_LIMITS, parseClientSignEvent, serverSignId, signEventFromPhrase, speechEventFromCaption, typedSignEvent, withdrawSignEvent, type BridgeEvent,
} from '../../../shared/signbridge/events.ts';
import { formatGloss, glossToPlainText, parseGloss } from '../../../shared/signbridge/gloss.ts';
import type { Caption } from '../../../shared/protocol.ts';

const valid = { type: 'sign.final', id: 'p1abc', lang: 'ase', text: 'HELLO fs-ANNA', confidence: 0.9, source: 'recognized' };

test('a valid recognized final is accepted and normalized', () => {
  const r = parseClientSignEvent({ ...valid, text: '  HELLO fs-ANNA  ', extra: 'ignored' });
  assert.ok(r.ok);
  assert.deepEqual(r.event, { type: 'sign.final', id: 'p1abc', lang: 'ase', text: 'HELLO fs-ANNA', confidence: 0.9, source: 'recognized' });
});

test('typed text must use a written language; recognized text a sign language', () => {
  assert.ok(parseClientSignEvent({ ...valid, source: 'typed', lang: 'ru', text: 'Привет' }).ok);
  assert.equal(parseClientSignEvent({ ...valid, source: 'typed', lang: 'ase' }).ok, false);
  assert.equal(parseClientSignEvent({ ...valid, lang: 'en' }).ok, false);
  assert.equal(parseClientSignEvent({ ...valid, lang: 'xx' }).ok, false);
});

test('malformed payloads are rejected', () => {
  const bad: unknown[] = [
    null, 'string', 42,
    { ...valid, type: 'speech.final' }, // clients cannot inject speech events
    { ...valid, type: 'sign.other' },
    { ...valid, id: '' }, { ...valid, id: 'has space' }, { ...valid, id: 'x'.repeat(BRIDGE_LIMITS.idMax + 1) }, { ...valid, id: 7 },
    { ...valid, text: 5 }, { ...valid, text: 'x'.repeat(BRIDGE_LIMITS.textMax + 1) }, { ...valid, text: '   ' },
    { ...valid, confidence: 1.2 }, { ...valid, confidence: -0.1 }, { ...valid, confidence: Number.NaN }, { ...valid, confidence: '0.9' },
    { ...valid, source: 'speech' }, { ...valid, uncertain: 'yes' },
  ];
  for (const b of bad) assert.equal(parseClientSignEvent(b).ok, false, JSON.stringify(b));
});

test('an empty partial is allowed (it withdraws a tentative phrase), an empty final is not', () => {
  assert.ok(parseClientSignEvent(withdrawSignEvent('p1', 'ase')).ok);
  assert.equal(parseClientSignEvent({ ...valid, text: '' }).ok, false);
});

test('client builders produce events the server accepts', () => {
  const phrase = { id: 'pX1', gloss: 'NAME(?) WHAT', confidence: 0.5234, uncertain: true };
  const ev = signEventFromPhrase(phrase, 'sign.partial', 'ase');
  assert.deepEqual(ev, { type: 'sign.partial', id: 'pX1', lang: 'ase', text: 'NAME(?) WHAT', confidence: 0.523, source: 'recognized', uncertain: true });
  assert.ok(parseClientSignEvent(ev).ok);
  assert.ok(parseClientSignEvent(typedSignEvent('t1', ' Hi there ', 'en')).ok);
  assert.equal(typedSignEvent('t1', ' Hi there ', 'en').text, 'Hi there');
});

test('server ids are namespaced per user', () => {
  assert.equal(serverSignId('u1', 'p1'), 'u1:sign:p1');
});

test('speech captions map to speech.* events with every required field', () => {
  const partial: Caption = { id: 'u2:1:1', speakerId: 'u2', original: 'Привет', translated: '', sourceLang: 'ru', targetLang: 'en', final: false, ts: 1000 };
  const p = speechEventFromCaption(partial);
  assert.equal(p.type, 'speech.partial');
  assert.equal(p.text, 'Привет');
  assert.equal(p.lang, 'ru');
  assert.equal(p.pending, true);
  assert.equal(p.original, null);

  const final: Caption = { ...partial, translated: 'Hello', final: true, ts: 2000 };
  const f: BridgeEvent = speechEventFromCaption(final);
  for (const k of ['id', 'speakerId', 'lang', 'text', 'confidence', 'timestamp'] as const) assert.ok(k in f, `missing ${k}`);
  assert.deepEqual(f, { type: 'speech.final', id: 'u2:1:1', speakerId: 'u2', lang: 'en', text: 'Hello', confidence: null, timestamp: 2000, source: 'speech', original: { lang: 'ru', text: 'Привет' } });
});

test('speech translator codes map back to app language codes', () => {
  const c: Caption = { id: 'x', speakerId: 'u', original: '你好', translated: 'Hello', sourceLang: 'zh-Hans', targetLang: 'en', final: true, ts: 1 };
  assert.equal(speechEventFromCaption(c).original?.lang, 'zh');
});

test('gloss notation round-trips and renders word by word', () => {
  const tokens = [
    { text: 'HELLO', kind: 'sign' as const },
    { text: 'ANNA', kind: 'fingerspelled' as const },
    { text: 'I-LOVE-YOU', kind: 'sign' as const, uncertain: true },
  ];
  const g = formatGloss(tokens);
  assert.equal(g, 'HELLO fs-ANNA I-LOVE-YOU(?)');
  assert.deepEqual(parseGloss(g), [
    { text: 'HELLO', kind: 'sign', uncertain: false },
    { text: 'ANNA', kind: 'fingerspelled', uncertain: false },
    { text: 'I-LOVE-YOU', kind: 'sign', uncertain: true },
  ]);
  assert.equal(glossToPlainText(g), 'Hello Anna I love you');
  assert.equal(glossToPlainText('ПРИВЕТ КАК ДЕЛА'), 'Привет как дела');
  assert.equal(glossToPlainText(''), '');
});
