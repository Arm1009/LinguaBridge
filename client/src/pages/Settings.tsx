import { useState } from 'react';
import { Headphones, Languages, Moon, Sun } from 'lucide-react';
import { LanguageSelect, PageHeader, Toggle, VoiceGenderPicker } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useTheme } from '../context/ThemeContext';
import type { Me } from '../lib/types';
import { SignSettingsCard } from '../signbridge/components/SignSettingsCard';

export function SettingsPage() {
  const { user, update } = useAuth();
  const toast = useToast();
  const { theme, set: setTheme } = useTheme();
  const [saving, setSaving] = useState(false);

  const save = async (patch: Partial<Me>) => {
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

  const u = user!;
  return (
    <div className="animate-fade-up">
      <PageHeader title="Language settings" subtitle="These are your defaults. You can also change them during a call." />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-6 sm:p-7">
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-500">
              <Languages className="h-5 w-5" />
            </div>
            <h2 className="font-semibold">Translation</h2>
          </div>
          <div className="space-y-5">
            <div>
              <label className="label" htmlFor="native">Language I speak</label>
              <LanguageSelect id="native" value={u.nativeLanguage} onChange={(v) => save({ nativeLanguage: v })} />
              <p className="mt-1.5 text-xs text-ink-400">Speech recognition is tuned for this language. Choosing it explicitly gives the best accuracy, especially for Armenian.</p>
            </div>
            <div>
              <label className="label" htmlFor="subtitle">Show me translations in</label>
              <LanguageSelect id="subtitle" value={u.subtitleLanguage} onChange={(v) => save({ subtitleLanguage: v })} />
              <p className="mt-1.5 text-xs text-ink-400">Whatever language the other person speaks, you'll read (and optionally hear) it in this language.</p>
            </div>
            <div className="divide-y divide-ink-100 dark:divide-white/5">
              <Toggle checked={u.autoDetect} disabled={saving} onChange={(v) => save({ autoDetect: v })} label="Auto-detect the language I speak" description="Useful if you switch between languages mid-call. Slightly slower and less accurate than a fixed language." />
              <Toggle checked={u.showOriginal} disabled={saving} onChange={(v) => save({ showOriginal: v })} label="Show original text under translations" description="See exactly what was recognized alongside the translation." />
            </div>
          </div>
        </section>

        <div className="space-y-6">
          <section className="card p-6 sm:p-7">
            <div className="mb-3 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-500/10 text-violet-500">
                <Headphones className="h-5 w-5" />
              </div>
              <h2 className="font-semibold">AI voice translation</h2>
            </div>
            <Toggle
              checked={u.voiceTranslation}
              disabled={saving}
              onChange={(v) => save({ voiceTranslation: v })}
              label="Speak translations aloud"
              description="Hear a natural neural voice read the other person's words in your language. The original voice is turned down while the translation plays. Headphones recommended."
            />
            <div className="mt-4">
              <div className="label">Voice that translates for me</div>
              <VoiceGenderPicker value={u.voiceGender ?? 'female'} disabled={saving} onChange={(v) => save({ voiceGender: v })} />
            </div>
          </section>

          <section className="card p-6 sm:p-7">
            <h2 className="mb-4 font-semibold">Appearance</h2>
            <div className="grid grid-cols-2 gap-3">
              {(['light', 'dark'] as const).map((t) => (
                <button key={t} onClick={() => setTheme(t)} className={`flex items-center justify-center gap-2 rounded-2xl border-2 px-4 py-4 text-sm font-semibold capitalize transition ${theme === t ? 'border-brand-500 bg-brand-500/5' : 'border-ink-200 dark:border-white/10'}`}>
                  {t === 'light' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />} {t}
                </button>
              ))}
            </div>
          </section>
        </div>

        <SignSettingsCard />
      </div>
    </div>
  );
}
