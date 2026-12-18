import { GoogleGenAI } from '@google/genai';
import { env } from '../../env.ts';
import { buildTranslationPrompt, LLM_TIMEOUT_MS, TRANSLATION_SYSTEM_PROMPT, type ContextualTranslator } from '../contextual.ts';

let client: GoogleGenAI | null = null;
function getClient(): GoogleGenAI {
  client ??= new GoogleGenAI({ apiKey: env.gemini.apiKey });
  return client;
}

/** Google Gemini: has a free tier (aistudio.google.com), a good option without a paid key. */
async function complete(system: string, prompt: string): Promise<string> {
  const response = await getClient().models.generateContent({
    model: env.gemini.model,
    contents: prompt,
    config: {
      systemInstruction: system,
      temperature: 0.2,
      abortSignal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    },
  });
  const out = response.text?.trim();
  if (!out) throw new Error('Gemini returned no translation');
  return out;
}

export const geminiTranslator: ContextualTranslator = {
  name: 'Gemini',
  isConfigured: () => !!env.gemini.apiKey,
  complete,
  translate: (text, from, to, context) => complete(TRANSLATION_SYSTEM_PROMPT, buildTranslationPrompt(text, from, to, context)),
};
