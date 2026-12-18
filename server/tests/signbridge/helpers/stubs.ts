import type { LlmCompleter } from '../../../src/signbridge/composer.ts';
import type { TextToSpeechProvider, TranslationProvider } from '../../../src/translation/types.ts';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Deterministic machine translation: "[en>ru] text". */
export function stubTranslator(configured = true, delayMs = 0): TranslationProvider & { calls: string[] } {
  const calls: string[] = [];
  return {
    name: 'stub-mt',
    calls,
    isConfigured: () => configured,
    async translate(text, from, to) {
      calls.push(text);
      if (delayMs) await sleep(delayMs);
      return `[${from}>${to}] ${text}`;
    },
  };
}

/** Deterministic LLM with configurable latency / failure. */
export function stubLlm(opts: { delayMs?: number; fail?: boolean } = {}): LlmCompleter & { prompts: { system: string; prompt: string }[] } {
  const prompts: { system: string; prompt: string }[] = [];
  return {
    name: 'stub-llm',
    prompts,
    isConfigured: () => true,
    async complete(system, prompt) {
      prompts.push({ system, prompt });
      if (opts.delayMs) await sleep(opts.delayMs);
      if (opts.fail) throw new Error('model unavailable');
      const body = /<glosses>\n([\s\S]*?)\n<\/glosses>/.exec(prompt)?.[1] ?? /<utterance>\n([\s\S]*?)\n<\/utterance>/.exec(prompt)?.[1] ?? '';
      return `"LLM(${body})"`;
    },
  };
}

export function stubTts(): TextToSpeechProvider & { spoken: string[] } {
  const spoken: string[] = [];
  return {
    name: 'stub-tts',
    spoken,
    isConfigured: () => true,
    async synthesize(text) {
      spoken.push(text);
      return Buffer.from(`mp3:${text}`);
    },
  };
}
