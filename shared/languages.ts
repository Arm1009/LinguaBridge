/**
 * Single source of truth for supported languages.
 *
 * To add a language: append one entry. Every field is provider-specific
 * metadata verified against the Azure language-support tables:
 *   - sttLocale:     Azure Speech real-time speech-to-text locale
 *   - translatorCode: Azure Translator (text) language code
 *   - ttsVoices:      Azure neural voices (female / male) used for optional voice translation
 */
export type VoiceGender = 'female' | 'male';
export const VOICE_GENDERS: VoiceGender[] = ['female', 'male'];

export interface LanguageDef {
  code: string; // app-wide id (stable, stored in DB)
  name: string; // English name
  nativeName: string; // endonym shown in UI
  flag: string;
  rtl?: boolean;
  sttLocale: string;
  translatorCode: string;
  ttsVoices: Record<VoiceGender, string>;
}

export const LANGUAGES: LanguageDef[] = [
  { code: 'hy', name: 'Armenian', nativeName: 'Հայերեն', flag: '🇦🇲', sttLocale: 'hy-AM', translatorCode: 'hy', ttsVoices: { female: 'hy-AM-AnahitNeural', male: 'hy-AM-HaykNeural' } },
  { code: 'zh', name: 'Chinese (Simplified)', nativeName: '简体中文', flag: '🇨🇳', sttLocale: 'zh-CN', translatorCode: 'zh-Hans', ttsVoices: { female: 'zh-CN-XiaoxiaoNeural', male: 'zh-CN-YunxiNeural' } },
  { code: 'en', name: 'English', nativeName: 'English', flag: '🇺🇸', sttLocale: 'en-US', translatorCode: 'en', ttsVoices: { female: 'en-US-JennyNeural', male: 'en-US-GuyNeural' } },
  { code: 'ru', name: 'Russian', nativeName: 'Русский', flag: '🇷🇺', sttLocale: 'ru-RU', translatorCode: 'ru', ttsVoices: { female: 'ru-RU-SvetlanaNeural', male: 'ru-RU-DmitryNeural' } },
  { code: 'es', name: 'Spanish', nativeName: 'Español', flag: '🇪🇸', sttLocale: 'es-ES', translatorCode: 'es', ttsVoices: { female: 'es-ES-ElviraNeural', male: 'es-ES-AlvaroNeural' } },
  { code: 'fr', name: 'French', nativeName: 'Français', flag: '🇫🇷', sttLocale: 'fr-FR', translatorCode: 'fr', ttsVoices: { female: 'fr-FR-DeniseNeural', male: 'fr-FR-HenriNeural' } },
  { code: 'de', name: 'German', nativeName: 'Deutsch', flag: '🇩🇪', sttLocale: 'de-DE', translatorCode: 'de', ttsVoices: { female: 'de-DE-KatjaNeural', male: 'de-DE-ConradNeural' } },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', flag: '🇸🇦', rtl: true, sttLocale: 'ar-SA', translatorCode: 'ar', ttsVoices: { female: 'ar-SA-ZariyahNeural', male: 'ar-SA-HamedNeural' } },
  { code: 'ja', name: 'Japanese', nativeName: '日本語', flag: '🇯🇵', sttLocale: 'ja-JP', translatorCode: 'ja', ttsVoices: { female: 'ja-JP-NanamiNeural', male: 'ja-JP-KeitaNeural' } },
  { code: 'ko', name: 'Korean', nativeName: '한국어', flag: '🇰🇷', sttLocale: 'ko-KR', translatorCode: 'ko', ttsVoices: { female: 'ko-KR-SunHiNeural', male: 'ko-KR-InJoonNeural' } },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe', flag: '🇹🇷', sttLocale: 'tr-TR', translatorCode: 'tr', ttsVoices: { female: 'tr-TR-EmelNeural', male: 'tr-TR-AhmetNeural' } },
];

/** Azure continuous language identification accepts at most this many candidate locales. */
export const MAX_AUTO_DETECT_LANGUAGES = 10;

export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code);
const byCode = new Map(LANGUAGES.map((l) => [l.code, l]));
const byLocale = new Map(LANGUAGES.map((l) => [l.sttLocale.toLowerCase(), l]));

export function getLanguage(code: string): LanguageDef | undefined {
  return byCode.get(code);
}
export function languageFromLocale(locale: string): LanguageDef | undefined {
  return byLocale.get(locale.toLowerCase());
}
export function isLanguageCode(code: unknown): code is string {
  return typeof code === 'string' && byCode.has(code);
}
