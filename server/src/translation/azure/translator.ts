import { env } from '../../env.ts';
import type { TranslationProvider } from '../types.ts';

export const azureTranslator: TranslationProvider = {
  name: 'Azure AI Translator',
  isConfigured: () => !!env.azure.translatorKey,

  async translate(text, from, to) {
    const params = new URLSearchParams({ 'api-version': '3.0', to });
    if (from) params.set('from', from);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json; charset=UTF-8',
      'Ocp-Apim-Subscription-Key': env.azure.translatorKey!,
    };
    if (env.azure.translatorRegion && env.azure.translatorRegion !== 'global') {
      headers['Ocp-Apim-Subscription-Region'] = env.azure.translatorRegion;
    }
    const res = await fetch(`${env.azure.translatorEndpoint.replace(/\/$/, '')}/translate?${params}`, {
      method: 'POST',
      headers,
      body: JSON.stringify([{ Text: text }]),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Translator HTTP ${res.status}: ${body.slice(0, 300)}`);
    }
    const data = (await res.json()) as Array<{ translations: Array<{ text: string; to: string }> }>;
    const out = data[0]?.translations?.[0]?.text;
    if (typeof out !== 'string') throw new Error('Translator returned no translation');
    return out;
  },
};
