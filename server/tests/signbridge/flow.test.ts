/**
 * Integration: the whole Sign Bridge path without a browser, database or cloud services.
 *
 *   synthetic keypoint frames → recognizer (rule-based or demo) → PhraseAssembler
 *   → client events → parseClientSignEvent (server validation) → SignSession
 *   → composer (stub LLM / MT) → bridge events + captions to both sides, TTS to the listener
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseClientSignEvent, signEventFromPhrase, speechEventFromCaption, typedSignEvent, withdrawSignEvent, type BridgeEvent, type ClientSignEvent } from '../../../shared/signbridge/events.ts';
import { needsReview, PhraseAssembler, type Phrase } from '../../../shared/signbridge/phrase.ts';
import { pickRecognizer, type LandmarkFrame, type SignRecognizer } from '../../../shared/signbridge/recognizers/index.ts';
import type { Caption, CallSettings } from '../../../shared/protocol.ts';
import { createSignComposer } from '../../src/signbridge/composer.ts';
import { SignSession } from '../../src/signbridge/session.ts';
import { hold, makeHand, SHAPES } from './helpers/hands.ts';
import { sleep, stubLlm, stubTranslator, stubTts } from './helpers/stubs.ts';

const signer: CallSettings = { spokenLanguage: 'en', subtitleLanguage: 'en', voiceTranslation: false, voiceGender: 'female', signMode: true, signLanguage: 'ase' };
const listener: CallSettings = { spokenLanguage: 'ru', subtitleLanguage: 'ru', voiceTranslation: true, voiceGender: 'male' };

/** The signer's device: recognizer + assembler, holding uncertain phrases for review like the UI does. */
function device(recognizer: SignRecognizer, send: (e: ClientSignEvent) => void) {
  const review: Phrase[] = [];
  const assembler = new PhraseAssembler(
    {
      onPartial: (p) => send(signEventFromPhrase(p, 'sign.partial', recognizer.signLanguage)),
      onFinal: (p) => (needsReview(p) ? review.push(p) : send(signEventFromPhrase(p, 'sign.final', recognizer.signLanguage))),
    },
    { pauseMs: 400 },
  );
  return {
    review,
    async feed(frames: LandmarkFrame[]) {
      for (const f of frames) {
        for (const p of await recognizer.push(f)) assembler.push(p);
        assembler.tick(f.t, f.hands.length > 0);
      }
    },
  };
}

function server(opts: { llmDelayMs?: number } = {}) {
  const toBoth: BridgeEvent[] = [];
  const captions: Caption[] = [];
  const voice: { captionId: string; audio: Buffer }[] = [];
  const tts = stubTts();
  const session = new SignSession(
    {
      speakerId: 'signer-1',
      getSpeakerSettings: () => signer,
      getListenerSettings: () => listener,
      emitBridge: (e) => toBoth.push(e),
      emitCaption: (c) => captions.push(c),
      emitVoice: (captionId, audio) => voice.push({ captionId, audio }),
    },
    { composer: createSignComposer({ llm: () => stubLlm({ delayMs: opts.llmDelayMs }), translator: stubTranslator(), llmBudgetMs: 1000, log: () => {} }), tts, partialIntervalMs: 20, log: () => {} },
  );
  const sent: ClientSignEvent[] = [];
  const receive = (e: ClientSignEvent) => {
    sent.push(e);
    const parsed = parseClientSignEvent(JSON.parse(JSON.stringify(e))); // as if over the wire
    assert.ok(parsed.ok, `server rejected ${JSON.stringify(e)}`);
    session.handle(parsed.event);
  };
  return { session, toBoth, captions, voice, tts, sent, receive };
}

test('fingerspelled H-I + END reaches the listener as a translated sentence, caption and voice', async () => {
  const srv = server();
  const rec = pickRecognizer('ase', 'auto')!.create('ase');
  const dev = device(rec, srv.receive);
  const two = (s: keyof typeof SHAPES) => [makeHand(SHAPES[s]!), { ...makeHand(SHAPES[s]!), handedness: 'Left' as const }];
  // Real signing takes time; pauses between segments let the server's throttled drafts run.
  await dev.feed(hold(0, 600, [makeHand(SHAPES.H!)]));
  await sleep(60);
  await dev.feed(hold(600, 600, [makeHand(SHAPES.I!)]));
  await sleep(60);
  await dev.feed(hold(1200, 800, two('OPEN')));
  const endedAt = Date.now();
  await sleep(60);
  await srv.session.idle();

  assert.deepEqual(srv.sent.map((e) => `${e.type}:${e.text}`), ['sign.partial:fs-H', 'sign.partial:fs-HI', 'sign.final:fs-HI']);
  const partials = srv.toBoth.filter((e) => e.type === 'sign.partial');
  assert.ok(partials.length >= 2, 'tentative phrase shown while signing');
  assert.ok(partials.some((e) => e.pending), 'raw gloss shown at once, marked pending');
  assert.ok(partials.some((e) => !e.pending && e.text === '[en>ru] Hi'), 'then a fast draft translation');

  const final = srv.toBoth.find((e) => e.type === 'sign.final')!;
  assert.equal(final.text, 'LLM(fs-HI)');
  assert.equal(final.lang, 'ru');
  assert.deepEqual(final.original, { lang: 'ase', text: 'fs-HI' });
  assert.equal(final.speakerId, 'signer-1');
  assert.equal(final.id, partials[0]!.id, 'final replaces the partial in place');
  assert.ok(final.confidence! > 0.6);
  assert.ok(final.timestamp - endedAt < 2000, 'END → final well within 2 s (pipeline overhead only)');

  assert.equal(srv.captions.length, 1);
  assert.equal(srv.captions[0]!.translated, 'LLM(fs-HI)');
  assert.equal(srv.captions[0]!.original, 'fs-HI');
  await sleep(10);
  assert.deepEqual(srv.tts.spoken, ['LLM(fs-HI)'], 'listener asked for voice → TTS in their language');
  assert.equal(srv.voice[0]!.captionId, final.id);
});

test('demo recognizer: confident phrase is sent; the uncertain one waits for the signer', async () => {
  const srv = server();
  const rec = pickRecognizer('ase', 'mock')!.create('ase', { holdMs: 200 });
  const dev = device(rec, srv.receive);
  const hand = [makeHand(SHAPES.B!)];
  // 10 raise-and-hold gestures = the whole demo script (3 phrases).
  const frames: LandmarkFrame[] = [];
  for (let i = 0; i < 10; i++) frames.push(...hold(i * 600, 300, hand), ...hold(i * 600 + 300, 300, []));
  await dev.feed(frames);
  await srv.session.idle();

  const finals = srv.sent.filter((e) => e.type === 'sign.final').map((e) => e.text);
  assert.deepEqual(finals, ['HELLO HOW YOU', 'THANK-YOU']);
  assert.equal(dev.review.length, 1, 'low-confidence phrase is held for review, not sent as fact');
  assert.equal(dev.review[0]!.gloss, 'NAME(?) YOUR WHAT');

  // The signer corrects it by typing; the correction replaces the tentative phrase (same id).
  srv.receive(typedSignEvent(dev.review[0]!.id, 'What is your name?', 'en'));
  await srv.session.idle();
  const corrected = srv.toBoth.filter((e) => e.type === 'sign.final').at(-1)!;
  assert.equal(corrected.source, 'typed');
  assert.equal(corrected.text, 'LLM(What is your name?)');
  assert.equal(corrected.id.endsWith(dev.review[0]!.id), true);
});

test('typed fallback works without any recognizer', async () => {
  const srv = server();
  srv.receive(typedSignEvent('t1', 'See you tomorrow', 'en'));
  await srv.session.idle();
  const f = srv.toBoth.at(-1)!;
  assert.equal(f.type, 'sign.final');
  assert.equal(f.source, 'typed');
  assert.equal(f.confidence, 1);
  assert.equal(f.text, 'LLM(See you tomorrow)');
});

test('withdrawing a tentative phrase clears it on both sides and ignores late partials', async () => {
  const srv = server();
  srv.receive({ type: 'sign.partial', id: 'w1', lang: 'ase', text: 'NAME(?)', confidence: 0.5, source: 'recognized', uncertain: true });
  srv.receive(withdrawSignEvent('w1', 'ase'));
  srv.receive({ type: 'sign.partial', id: 'w1', lang: 'ase', text: 'NAME(?) LATE', confidence: 0.5, source: 'recognized' });
  await sleep(60);
  const forW1 = srv.toBoth.filter((e) => e.id === 'signer-1:sign:w1');
  assert.equal(forW1.at(-1)!.text, '', 'last event for the phrase is the withdrawal');
  assert.equal(forW1.filter((e) => e.text.includes('LATE')).length, 0);
  assert.equal(srv.captions.length, 0);
});

test('finals keep their order even when the composer is slow', async () => {
  const srv = server({ llmDelayMs: 40 });
  srv.receive(typedSignEvent('o1', 'first', 'en'));
  srv.receive(typedSignEvent('o2', 'second', 'en'));
  await srv.session.idle();
  assert.deepEqual(srv.toBoth.filter((e) => e.type === 'sign.final').map((e) => e.text), ['LLM(first)', 'LLM(second)']);
});

test('a stopped session (call ended) emits nothing more', async () => {
  const srv = server({ llmDelayMs: 50 });
  srv.receive(typedSignEvent('s1', 'bye', 'en'));
  srv.session.stop();
  await srv.session.idle();
  assert.equal(srv.toBoth.filter((e) => e.type === 'sign.final').length, 0);
});

test('speech → signer: the speaking side\'s captions arrive as speech.* events', () => {
  const partial = speechEventFromCaption({ id: 'b:1:1', speakerId: 'b', original: 'Как дела', translated: 'How are you', sourceLang: 'ru', targetLang: 'en', final: false, ts: 5 });
  assert.equal(partial.type, 'speech.partial');
  assert.equal(partial.text, 'How are you');
  assert.equal(partial.lang, 'en');
  assert.deepEqual(partial.original, { lang: 'ru', text: 'Как дела' });
});
