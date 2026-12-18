import clsx from 'clsx';
import { getSignLanguage, SIGN_LANGUAGES } from '@shared/signLanguages';
import { pickRecognizer } from '@shared/signbridge/recognizers';
import '../customRecognizers';
import { Toggle } from '../../components/ui';
import { S } from '../strings';

interface Props {
  signMode: boolean;
  signLanguage: string;
  /** Recognizer preference from the server ('auto' | 'mock' | id). */
  recognizer: string;
  onChange(patch: { signMode?: boolean; signLanguage?: string }): void;
  disabled?: boolean;
  /** Call screen styling (always dark). */
  onDark?: boolean;
  idPrefix: string;
}

/** What recognition the user will get for a sign language, stated honestly. */
export function recognitionNote(signLanguage: string, preference: string): { text: string; available: boolean; simulated: boolean } {
  const r = pickRecognizer(signLanguage, preference);
  if (!r) return { text: S.recognitionUnavailable, available: false, simulated: false };
  if (r.simulated) return { text: S.demoMode, available: true, simulated: true };
  return { text: S.recognitionAvailable(r.description), available: true, simulated: false };
}

/** "I use sign language" switch + sign language picker. Shared by Settings and the in-call panel. */
export function SignModeControls({ signMode, signLanguage, recognizer, onChange, disabled, onDark, idPrefix }: Props) {
  const note = recognitionNote(signLanguage, recognizer);
  const selectId = `${idPrefix}-sign-language`;
  return (
    <div className={clsx('space-y-3', onDark && '[&_.text-ink-500]:!text-white/60')}>
      <Toggle checked={signMode} disabled={disabled} onChange={(v) => onChange({ signMode: v })} label={S.iUseSignLanguage} description={S.iUseSignLanguageHint} />
      <div>
        <label className={clsx('label', onDark && '!text-white/50')} htmlFor={selectId}>
          {S.mySignLanguage}
        </label>
        <select
          id={selectId}
          className={clsx('input cursor-pointer', onDark && 'border-white/10 bg-white/5 text-white')}
          value={signLanguage}
          disabled={disabled}
          onChange={(e) => onChange({ signLanguage: e.target.value })}
          aria-describedby={`${selectId}-note`}
        >
          {SIGN_LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.short ? `${l.short} — ${l.name}` : l.name}
            </option>
          ))}
        </select>
        <p id={`${selectId}-note`} className={clsx('mt-1.5 text-xs', onDark ? 'text-white/70' : 'text-ink-500 dark:text-ink-400', note.simulated && 'font-semibold text-amber-600 dark:text-amber-300')}>
          {getSignLanguage(signLanguage)?.name}: {note.text}
        </p>
      </div>
    </div>
  );
}
