/**
 * Turns what the signer produced into text for the other participant:
 *   - recognized glosses → one natural sentence in the listener's language (LLM), or a
 *     word-by-word rendering + machine translation when no LLM is configured or it is too slow;
 *   - typed text → translation (LLM with context, else machine translation).
 *
 * The composer never invents text when nothing is configured: it returns the original with
 * via 'untranslated' and the UI says so.
 */
import { getLanguage } from '../../../shared/languages.ts';
import { getSignLanguage } from '../../../shared/signLanguages.ts';
import { glossToPlainText } from '../../../shared/signbridge/gloss.ts';
import { buildTranslationPrompt, type ContextLine } from '../translation/contextual.ts';
import type { TranslationProvider } from '../translation/types.ts';

export interface LlmCompleter {
  readonly name: string;
  isConfigured(): boolean;
  complete(system: string, prompt: string): Promise<string>;
}

export type ComposeVia = 'llm' | 'machine-translation' | 'rules' | 'same-language' | 'untranslated';

export interface ComposeResult {
  text: string;
  /** App language code of `text`. */
  lang: string;
  via: ComposeVia;
}

export interface SignComposer {
  /** Fast draft for partial captions: word-by-word rendering + machine translation. */
  draft(gloss: string, signLang: string, target: string): Promise<ComposeResult>;
  /** Final sentence for a recognized phrase. */
  compose(gloss: string, signLang: string, target: string, context: ContextLine[]): Promise<ComposeResult>;
  /** Final text for a typed message. */
  translateTyped(text: string, from: string, target: string, context: ContextLine[]): Promise<ComposeResult>;
}

export const SIGN_SYSTEM_PROMPT = [
  'You are the interpreter in a live video call between a Deaf or hard-of-hearing person who uses a sign language and a hearing person who does not sign.',
  'An automatic sign recognizer turned the signer\'s latest phrase into glosses: uppercase words, one per sign, in the order they were signed.',
  '"fs-WORD" is a fingerspelled word (often a name). A token ending in "(?)" is one the recognizer was unsure about.',
  'Sign language grammar is not the grammar of the spoken language: it often uses topic-comment order, omits articles and copulas, puts time first, and marks questions and negation on the face, which the recognizer cannot see.',
  'Write what the signer most plausibly meant as one natural sentence in the requested language.',
  'Do not add facts the glosses do not support. If the glosses are too fragmentary for a sentence, give a literal word-by-word rendering instead.',
  'Earlier lines are given only as context; do not repeat them.',
  'Reply with the sentence only: no quotes, notes, alternatives or explanations.',
].join(' ');

export const TYPED_SYSTEM_PROMPT = [
  'You are the interpreter in a live video call. A Deaf or hard-of-hearing participant typed the message below instead of signing it.',
  'Translate it naturally for the other participant, keeping the tone and keeping names as they are.',
  'Earlier lines of the conversation are given only as context; do not translate them again.',
  'Reply with the translation of the current message only: no quotes, notes, alternatives or explanations.',
].join(' ');

export function buildSignPrompt(gloss: string, signLang: string, target: string, context: ContextLine[]): string {
  const sign = getSignLanguage(signLang);
  const signName = sign ? `${sign.name}${sign.short ? ` (${sign.short})` : ''}` : signLang;
  const targetName = getLanguage(target)?.name ?? target;
  const history = context.length ? `Previous lines from the same signer (context only):\n${context.map((c) => `- ${c.original} → ${c.translated}`).join('\n')}\n\n` : '';
  return `${history}Glosses of a phrase in ${signName}. Write it as one natural sentence in ${targetName}.\n\n<glosses>\n${gloss}\n</glosses>`;
}

/** Models sometimes wrap a one-line answer in quotes. */
function clean(text: string): string {
  return text.trim().replace(/^["“«'](.*)["”»']$/s, '$1').trim();
}

function withBudget<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const translatorCode = (appCode: string) => getLanguage(appCode)?.translatorCode ?? appCode;

export interface ComposerDeps {
  /** The LLM to use right now, if any (read per call, so configuration changes apply). */
  llm(): LlmCompleter | undefined;
  translator: TranslationProvider;
  llmBudgetMs: number;
  log?: (message: string) => void;
}

export function createSignComposer(deps: ComposerDeps): SignComposer {
  const log = deps.log ?? ((m: string) => console.warn(`[sign-bridge] ${m}`));

  async function machineTranslate(text: string, from: string, target: string): Promise<ComposeResult> {
    if (from === target) return { text, lang: target, via: 'same-language' };
    if (deps.translator.isConfigured()) {
      try {
        return { text: await deps.translator.translate(text, translatorCode(from), translatorCode(target)), lang: target, via: 'machine-translation' };
      } catch (err) {
        log(`machine translation failed: ${(err as Error).message}`);
      }
    }
    return { text, lang: from, via: 'untranslated' };
  }

  async function draft(gloss: string, signLang: string, target: string): Promise<ComposeResult> {
    const plain = glossToPlainText(gloss);
    const glossLang = getSignLanguage(signLang)?.glossLanguage ?? 'en';
    if (!plain) return { text: '', lang: target, via: 'rules' };
    const r = await machineTranslate(plain, glossLang, target);
    return r.via === 'same-language' ? { ...r, via: 'rules' } : r;
  }

  return {
    draft,

    async compose(gloss, signLang, target, context) {
      const llm = deps.llm();
      if (!llm) return draft(gloss, signLang, target);
      // The fallback runs alongside the LLM, so a slow LLM costs at most the budget, not budget + MT.
      const fallback = draft(gloss, signLang, target);
      fallback.catch(() => undefined);
      try {
        const text = clean(await withBudget(llm.complete(SIGN_SYSTEM_PROMPT, buildSignPrompt(gloss, signLang, target, context)), deps.llmBudgetMs));
        if (text) return { text, lang: target, via: 'llm' };
      } catch (err) {
        log(`${llm.name} could not compose the sentence, using the word-by-word draft: ${(err as Error).message}`);
      }
      return fallback;
    },

    async translateTyped(text, from, target, context) {
      if (from === target) return { text, lang: target, via: 'same-language' };
      const llm = deps.llm();
      if (llm) {
        try {
          const out = clean(
            await withBudget(llm.complete(TYPED_SYSTEM_PROMPT, buildTranslationPrompt(text, translatorCode(from), translatorCode(target), context)), deps.llmBudgetMs),
          );
          if (out) return { text: out, lang: target, via: 'llm' };
        } catch (err) {
          log(`${llm.name} could not translate a typed message, falling back: ${(err as Error).message}`);
        }
      }
      return machineTranslate(text, from, target);
    },
  };
}
