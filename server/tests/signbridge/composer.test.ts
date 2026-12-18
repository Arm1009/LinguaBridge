import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSignPrompt, createSignComposer, SIGN_SYSTEM_PROMPT } from '../../src/signbridge/composer.ts';
import { stubLlm, stubTranslator } from './helpers/stubs.ts';

const quiet = () => {};

test('LLM composes the final sentence in the listener language (quotes stripped)', async () => {
  const llm = stubLlm();
  const c = createSignComposer({ llm: () => llm, translator: stubTranslator(), llmBudgetMs: 1000, log: quiet });
  const r = await c.compose('HELLO fs-ANNA', 'ase', 'ru', [{ original: 'HI', translated: 'Привет' }]);
  assert.deepEqual(r, { text: 'LLM(HELLO fs-ANNA)', lang: 'ru', via: 'llm' });
  assert.equal(llm.prompts[0]!.system, SIGN_SYSTEM_PROMPT);
  assert.match(llm.prompts[0]!.prompt, /American Sign Language \(ASL\)/);
  assert.match(llm.prompts[0]!.prompt, /in Russian/);
  assert.match(llm.prompts[0]!.prompt, /HI → Привет/, 'context lines are included');
});

test('a slow LLM is abandoned after the budget and the word-by-word draft is used', async () => {
  const c = createSignComposer({ llm: () => stubLlm({ delayMs: 300 }), translator: stubTranslator(), llmBudgetMs: 50, log: quiet });
  const t0 = Date.now();
  const r = await c.compose('HELLO fs-ANNA', 'ase', 'ru', []);
  assert.ok(Date.now() - t0 < 250, 'did not wait for the LLM');
  assert.deepEqual(r, { text: '[en>ru] Hello Anna', lang: 'ru', via: 'machine-translation' });
});

test('the fallback translation runs alongside the LLM: a slow LLM costs the budget, not budget + MT', async () => {
  const c = createSignComposer({ llm: () => stubLlm({ delayMs: 600 }), translator: stubTranslator(true, 150), llmBudgetMs: 200, log: quiet });
  const t0 = Date.now();
  const r = await c.compose('HELLO', 'ase', 'ru', []);
  const took = Date.now() - t0;
  assert.equal(r.via, 'machine-translation');
  assert.ok(took < 330, `took ${took} ms (sequential would be ≥ 350 ms)`);
});

test('a failing LLM falls back to machine translation', async () => {
  const c = createSignComposer({ llm: () => stubLlm({ fail: true }), translator: stubTranslator(), llmBudgetMs: 500, log: quiet });
  assert.equal((await c.compose('THANK-YOU', 'ase', 'de', [])).via, 'machine-translation');
});

test('without LLM, glosses in the listener language need no translation', async () => {
  const mt = stubTranslator();
  const c = createSignComposer({ llm: () => undefined, translator: mt, llmBudgetMs: 500, log: quiet });
  assert.deepEqual(await c.compose('HELLO fs-ANNA', 'ase', 'en', []), { text: 'Hello Anna', lang: 'en', via: 'rules' });
  assert.equal(mt.calls.length, 0);
  // РЖЯ glosses are Russian.
  assert.deepEqual(await c.draft('ПРИВЕТ', 'rsl', 'ru'), { text: 'Привет', lang: 'ru', via: 'rules' });
});

test('with nothing configured, text is passed through and marked untranslated (never invented)', async () => {
  const c = createSignComposer({ llm: () => undefined, translator: stubTranslator(false), llmBudgetMs: 500, log: quiet });
  assert.deepEqual(await c.compose('HELLO', 'ase', 'hy', []), { text: 'Hello', lang: 'en', via: 'untranslated' });
  assert.deepEqual(await c.translateTyped('Привет', 'ru', 'hy', []), { text: 'Привет', lang: 'ru', via: 'untranslated' });
});

test('typed messages: same language untouched, otherwise LLM (context-aware) or MT', async () => {
  const llm = stubLlm();
  const withLlm = createSignComposer({ llm: () => llm, translator: stubTranslator(), llmBudgetMs: 500, log: quiet });
  assert.deepEqual(await withLlm.translateTyped('Hi!', 'en', 'en', []), { text: 'Hi!', lang: 'en', via: 'same-language' });
  assert.deepEqual(await withLlm.translateTyped('Привет', 'ru', 'zh', []), { text: 'LLM(Привет)', lang: 'zh', via: 'llm' });
  const mtOnly = createSignComposer({ llm: () => undefined, translator: stubTranslator(), llmBudgetMs: 500, log: quiet });
  assert.deepEqual(await mtOnly.translateTyped('Привет', 'ru', 'zh', []), { text: '[ru>zh-Hans] Привет', lang: 'zh', via: 'machine-translation' });
});

test('sign prompt names an unknown sign language code verbatim', () => {
  assert.match(buildSignPrompt('X', 'zzz', 'en', []), /phrase in zzz/);
});
