import Anthropic from '@anthropic-ai/sdk';
import { env } from '../../env.ts';
import { buildTranslationPrompt, LLM_TIMEOUT_MS, TRANSLATION_SYSTEM_PROMPT, type ContextualTranslator } from '../contextual.ts';

const MODEL = 'claude-opus-5-5';

let client: Anthropic | null = null;
function getClient(): Anthropic {
  // Short timeout and a single retry: the pipeline falls back to Azure on any error.
  client ??= new Anthropic({ apiKey: env.anthropic.apiKey, timeout: LLM_TIMEOUT_MS, maxRetries: 1 });
  return client;
}

async function complete(system: string, prompt: string): Promise<string> {
  const response = await getClient().beta.messages.create({
    model: MODEL,
    max_tokens: 2_000,
    // Translation of one sentence needs little reasoning; low effort keeps latency down.
    output_config: { effort: 'low' },
    // If a safety classifier declines a sentence, retry it on a fallback model instead of losing the caption.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system,
    messages: [{ role: 'user', content: prompt }],
  });

  if (response.stop_reason === 'refusal') throw new Error('Claude declined to translate this sentence');
  const out = response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
  if (!out) throw new Error('Claude returned no translation');
  return out;
}

export const claudeTranslator: ContextualTranslator = {
  name: 'Claude',
  isConfigured: () => !!env.anthropic.apiKey,
  complete,
  translate: (text, from, to, context) => complete(TRANSLATION_SYSTEM_PROMPT, buildTranslationPrompt(text, from, to, context)),
};
