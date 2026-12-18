import { claudeTranslator } from './claude/translator.ts';
import { geminiTranslator } from './gemini/translator.ts';
import type { ContextualTranslator } from './contextual.ts';

/** LLMs for final sentences, in order of preference; Azure Translator is the last resort. */
export const CONTEXTUAL_TRANSLATORS: ContextualTranslator[] = [claudeTranslator, geminiTranslator];

/** The first configured LLM, if any. */
export function activeLlm(): ContextualTranslator | undefined {
  return CONTEXTUAL_TRANSLATORS.find((t) => t.isConfigured());
}
