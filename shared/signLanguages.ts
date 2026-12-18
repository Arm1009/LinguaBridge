/**
 * Sign languages selectable in Sign Bridge (codes are ISO 639-3).
 *
 * Sign languages are full languages of their own, not spoken languages "on the hands":
 * ASL and BSL are mutually unintelligible, and Russian Sign Language (РЖЯ) is unrelated to
 * both. Recognition models are therefore registered per sign language (see
 * shared/signbridge/recognizer.ts), and a sign language without a model still works in
 * Sign Bridge through typed messages and live captions.
 *
 *   glossLanguage: app language (shared/languages.ts) in which glosses of this sign language
 *                  are conventionally written. Used as the source language when glosses are
 *                  turned into a sentence and translated.
 */
export interface SignLanguageDef {
  code: string;
  name: string;
  /** Common abbreviation shown in compact UI, when there is a well-established one. */
  short?: string;
  glossLanguage: string;
}

export const SIGN_LANGUAGES: SignLanguageDef[] = [
  { code: 'ase', name: 'American Sign Language', short: 'ASL', glossLanguage: 'en' },
  { code: 'bfi', name: 'British Sign Language', short: 'BSL', glossLanguage: 'en' },
  { code: 'rsl', name: 'Russian Sign Language', short: 'РЖЯ', glossLanguage: 'ru' },
  { code: 'aen', name: 'Armenian Sign Language', glossLanguage: 'hy' },
  { code: 'fsl', name: 'French Sign Language', short: 'LSF', glossLanguage: 'fr' },
  { code: 'gsg', name: 'German Sign Language', short: 'DGS', glossLanguage: 'de' },
  { code: 'ssp', name: 'Spanish Sign Language', short: 'LSE', glossLanguage: 'es' },
  { code: 'tsm', name: 'Turkish Sign Language', short: 'TİD', glossLanguage: 'tr' },
  { code: 'csl', name: 'Chinese Sign Language', short: 'CSL', glossLanguage: 'zh' },
  { code: 'jsl', name: 'Japanese Sign Language', short: 'JSL', glossLanguage: 'ja' },
  { code: 'kvk', name: 'Korean Sign Language', short: 'KSL', glossLanguage: 'ko' },
];

export const DEFAULT_SIGN_LANGUAGE = 'ase';

const byCode = new Map(SIGN_LANGUAGES.map((l) => [l.code, l]));

export function getSignLanguage(code: string | null | undefined): SignLanguageDef | undefined {
  return code ? byCode.get(code) : undefined;
}

export function isSignLanguageCode(code: unknown): code is string {
  return typeof code === 'string' && byCode.has(code);
}

/** "ASL — American Sign Language", or just the name when there is no abbreviation. */
export function signLanguageLabel(code: string | null | undefined): string {
  const l = getSignLanguage(code);
  if (!l) return code ?? '';
  return l.short ? `${l.short} — ${l.name}` : l.name;
}
