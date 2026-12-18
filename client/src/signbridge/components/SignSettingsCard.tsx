import { useState } from 'react';
import { AArrowDown, AArrowUp, Hand, Info } from 'lucide-react';
import { getLanguage } from '@shared/languages';
import { DEFAULT_SIGN_LANGUAGE } from '@shared/signLanguages';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useFeatures } from '../features';
import { S } from '../strings';
import { SignModeControls } from './SignModeControls';

const FONT_KEY = 'lb:sign-font-scale';
const SCALES = [1, 1.25, 1.5, 1.75, 2, 2.5];

/** Profile defaults for Sign Bridge. Rendered only when the feature is enabled for this user. */
export function SignSettingsCard() {
  const { signBridge } = useFeatures();
  const { user, update } = useAuth();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [scale, setScale] = useState(() => {
    try {
      return Number(localStorage.getItem(FONT_KEY)) || 1.25;
    } catch {
      return 1.25;
    }
  });
  if (!signBridge.enabled || !user) return null;

  const save = async (patch: { signMode?: boolean; signLanguage?: string }) => {
    setSaving(true);
    try {
      await update(patch);
      toast('Preferences saved', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const changeScale = (dir: 1 | -1) => {
    const i = Math.max(0, Math.min(SCALES.length - 1, SCALES.findIndex((s) => s >= scale - 0.001) + dir));
    const v = SCALES[i]!;
    setScale(v);
    try {
      localStorage.setItem(FONT_KEY, String(v));
    } catch {
      /* storage unavailable */
    }
  };

  return (
    <section className="card p-6 sm:p-7 lg:col-span-2" aria-labelledby="sign-bridge-settings">
      <div className="mb-3 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
          <Hand className="h-5 w-5" aria-hidden />
        </div>
        <h2 id="sign-bridge-settings" className="font-semibold">
          {S.title}
        </h2>
        <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ink-600 dark:bg-white/10 dark:text-ink-300">{S.beta}</span>
      </div>
      <p className="mb-4 text-sm text-ink-600 dark:text-ink-300">{S.settingsIntro}</p>
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <SignModeControls
            idPrefix="settings"
            signMode={user.signMode}
            signLanguage={user.signLanguage ?? DEFAULT_SIGN_LANGUAGE}
            recognizer={signBridge.recognizer}
            disabled={saving}
            onChange={(patch) => void save(patch)}
          />
          <p className="mt-3 text-xs text-ink-500 dark:text-ink-400">{S.writtenLanguageNote(getLanguage(user.subtitleLanguage)?.name ?? user.subtitleLanguage)}</p>
        </div>
        <div className="space-y-4">
          <div>
            <div className="label" id="caption-size-label">
              {S.captionSize}
            </div>
            <div className="flex items-center gap-3" role="group" aria-labelledby="caption-size-label">
              <button type="button" className="btn-secondary !px-3" onClick={() => changeScale(-1)} aria-label={S.smaller} disabled={scale <= SCALES[0]!}>
                <AArrowDown className="h-5 w-5" />
              </button>
              <span className="w-12 text-center text-sm font-semibold tabular-nums" aria-live="polite">
                {Math.round(scale * 100)}%
              </span>
              <button type="button" className="btn-secondary !px-3" onClick={() => changeScale(1)} aria-label={S.larger} disabled={scale >= SCALES[SCALES.length - 1]!}>
                <AArrowUp className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 rounded-2xl border border-ink-200 bg-white p-3 font-semibold leading-snug text-ink-950 dark:border-white/20 dark:bg-black dark:text-white" style={{ fontSize: `${1.125 * scale}rem` }}>
              Hello! How are you?
            </p>
          </div>
          <p className="flex gap-2 rounded-2xl bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>{S.disclaimer}</span>
          </p>
        </div>
      </div>
    </section>
  );
}
