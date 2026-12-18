import { azureSpeechToText } from './azure/speech.ts';
import { azureTranslator } from './azure/translator.ts';
import { azureTextToSpeech } from './azure/tts.ts';
import type { SpeechToTextProvider, TextToSpeechProvider, TranslationProvider } from './types.ts';

/**
 * Active providers. Azure was chosen because it is (as verified against its
 * language-support tables) one of the few vendors offering *real-time streaming*
 * recognition for Armenian (hy-AM) as well as Chinese (zh-CN), text translation
 * for both (hy / zh-Hans), Armenian neural voices, and continuous language ID.
 */
export const stt: SpeechToTextProvider = azureSpeechToText;
export const translator: TranslationProvider = azureTranslator;
export const tts: TextToSpeechProvider = azureTextToSpeech;

export function translationCapabilities() {
  return {
    speechToText: { provider: stt.name, configured: stt.isConfigured() },
    translation: { provider: translator.name, configured: translator.isConfigured() },
    voice: { provider: tts.name, configured: tts.isConfigured() },
    ready: stt.isConfigured() && translator.isConfigured(),
  };
}
