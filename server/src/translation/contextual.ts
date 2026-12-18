import { LANGUAGES } from '../../../shared/languages.ts';

/**
 * Shared pieces for LLM translators (Claude, Gemini) that translate FINAL
 * utterances with the previous few lines of the conversation as context.
 * They are much better than Azure Translator for low-resource languages such
 * as Armenian. Interim (partial) captions stay on Azure because they must be instant.
 */

export interface ContextLine {
  original: string;
  translated: string;
}

export interface ContextualTranslator {
  readonly name: string;
  isConfigured(): boolean;
  translate(text: string, from: string | null, to: string, context: ContextLine[]): Promise<string>;
  /** One-shot completion with a custom system prompt (used by Sign Bridge to turn glosses into sentences). */
  complete(system: string, prompt: string): Promise<string>;
}

/** A live caption that arrives later than this is useless; the pipeline falls back to Azure. */
export const LLM_TIMEOUT_MS = 8_000;

export const TRANSLATION_SYSTEM_PROMPT = [
  'You are the live interpreter in a video call between two people who speak different languages.',
  'You receive one utterance produced by speech recognition and translate it for the listener.',
  'Translate the meaning naturally, the way a fluent human interpreter would speak it, keeping the tone (casual stays casual) and keeping names as they are.',
  'Speech recognition can drop punctuation or mishear a word; when a word is obviously misrecognized, translate what the speaker most plausibly meant.',
  'Earlier lines of the conversation are given only as context for the current utterance; do not translate them again.',
  'Reply with the translation of the current utterance only: no quotes, notes, alternatives or explanations.',
].join(' ');

function languageName(code: string | null): string | null {
  if (!code) return null;
  const lang = LANGUAGES.find((l) => l.translatorCode === code || l.code === code);
  return lang ? lang.name : code;
}

export function buildTranslationPrompt(text: string, from: string | null, to: string, context: ContextLine[]): string {
  const source = languageName(from);
  const target = languageName(to);
  const history = context.length
    ? `Previous lines from the same speaker (context only):\n${context.map((c) => `- ${c.original} → ${c.translated}`).join('\n')}\n\n`
    : '';
  return `${history}Translate the current utterance ${source ? `from ${source} ` : ''}into ${target}.\n\n<utterance>\n${text}\n</utterance>`;
}
