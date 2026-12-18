/**
 * Gloss notation used on the wire between the signer's device and the server:
 *   HELLO           a sign (uppercase gloss; multi-word glosses are hyphenated: THANK-YOU)
 *   fs-ANNA         a fingerspelled word
 *   NAME(?)         a token the recognizer was unsure about
 * Example: "HELLO fs-ANNA NAME(?)"
 */

export type GlossTokenKind = 'sign' | 'fingerspelled';

export interface GlossToken {
  text: string;
  kind: GlossTokenKind;
  uncertain?: boolean;
}

const UNCERTAIN = '(?)';
const FS = 'fs-';

export function formatGloss(tokens: GlossToken[]): string {
  return tokens
    .filter((t) => t.text)
    .map((t) => (t.kind === 'fingerspelled' ? FS + t.text : t.text) + (t.uncertain ? UNCERTAIN : ''))
    .join(' ');
}

export function parseGloss(gloss: string): GlossToken[] {
  return gloss
    .split(/\s+/)
    .filter(Boolean)
    .map((raw) => {
      const uncertain = raw.endsWith(UNCERTAIN);
      const body = uncertain ? raw.slice(0, -UNCERTAIN.length) : raw;
      return body.startsWith(FS) ? { text: body.slice(FS.length), kind: 'fingerspelled' as const, uncertain } : { text: body, kind: 'sign' as const, uncertain };
    })
    .filter((t) => t.text);
}

/**
 * Word-by-word rendering of a gloss, used when no LLM is available and as the fast draft for
 * partial captions: "HELLO fs-ANNA I-LOVE-YOU" → "Hello Anna I love you".
 * It does not attempt grammar; sign language grammar is left to the LLM composer.
 */
export function glossToPlainText(gloss: string): string {
  const words = parseGloss(gloss).map((t) => {
    if (t.kind === 'fingerspelled') return t.text.charAt(0).toLocaleUpperCase() + t.text.slice(1).toLocaleLowerCase();
    return t.text.replace(/-/g, ' ').toLocaleLowerCase().replace(/\bi\b/g, 'I');
  });
  const text = words.join(' ').trim();
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}
