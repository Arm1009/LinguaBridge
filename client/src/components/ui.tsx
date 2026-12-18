import clsx from 'clsx';
import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import { initials } from '../lib/format';
import { LANGUAGES, getLanguage, type VoiceGender } from '@shared/languages';

export function Logo({ className, withText = true }: { className?: string; withText?: boolean }) {
  return (
    <Link to="/" className={clsx('flex items-center gap-2.5', className)}>
      <img src="/logo.svg" alt="" className="h-9 w-9 rounded-xl shadow-glow" />
      {withText && <span className="font-display text-lg font-extrabold tracking-tight">LinguaBridge</span>}
    </Link>
  );
}

const GRADIENTS = ['from-sky-400 to-indigo-500', 'from-fuchsia-400 to-rose-500', 'from-amber-400 to-orange-500', 'from-emerald-400 to-teal-500', 'from-violet-400 to-purple-600', 'from-cyan-400 to-blue-500'];

export function Avatar({ name, src, size = 44, online, className }: { name: string; src?: string | null; size?: number; online?: boolean; className?: string }) {
  const grad = GRADIENTS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % GRADIENTS.length];
  return (
    <div className={clsx('relative shrink-0', className)} style={{ width: size, height: size }}>
      {src ? (
        <img src={src} alt={name} className="h-full w-full rounded-full object-cover" />
      ) : (
        <div className={clsx('flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br font-semibold text-white', grad)} style={{ fontSize: size * 0.36 }}>
          {initials(name) || '?'}
        </div>
      )}
      {online !== undefined && (
        <span
          className={clsx('absolute bottom-0 right-0 rounded-full ring-2 ring-white dark:ring-ink-900', online ? 'bg-emerald-500' : 'bg-ink-300 dark:bg-ink-600')}
          style={{ width: Math.max(10, size * 0.24), height: Math.max(10, size * 0.24) }}
          aria-label={online ? 'Online' : 'Offline'}
        />
      )}
    </div>
  );
}

export function LanguageBadge({ code, className }: { code: string | null | undefined; className?: string }) {
  if (code === 'auto') return <span className={clsx('inline-flex items-center gap-1 rounded-full bg-brand-500/10 px-2 py-0.5 text-xs font-medium text-brand-600 dark:text-brand-300', className)}>✨ Auto-detect</span>;
  const l = code ? getLanguage(code) : undefined;
  if (!l) return null;
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded-full bg-ink-100 px-2 py-0.5 text-xs font-medium text-ink-700 dark:bg-white/10 dark:text-ink-200', className)}>
      <span>{l.flag}</span>
      {l.nativeName}
    </span>
  );
}

export function LanguageSelect({ value, onChange, allowAuto, id, className }: { value: string; onChange(v: string): void; allowAuto?: boolean; id?: string; className?: string }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={clsx('input cursor-pointer appearance-none bg-[length:16px] bg-[right_1rem_center] bg-no-repeat pr-10', className)} style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238f92a6' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}>
      {allowAuto && <option value="auto">✨ Auto-detect language</option>}
      {LANGUAGES.map((l) => (
        <option key={l.code} value={l.code}>
          {l.flag} {l.nativeName} — {l.name}
        </option>
      ))}
    </select>
  );
}

/** Two-button picker for the voice that reads translations aloud. */
export function VoiceGenderPicker({ value, onChange, disabled, className }: { value: VoiceGender; onChange(v: VoiceGender): void; disabled?: boolean; className?: string }) {
  const options: { id: VoiceGender; label: string; icon: string }[] = [
    { id: 'female', label: 'Female voice', icon: '👩' },
    { id: 'male', label: 'Male voice', icon: '👨' },
  ];
  return (
    <div role="radiogroup" aria-label="Translation voice" className={clsx('grid grid-cols-2 gap-3', className)}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          disabled={disabled}
          onClick={() => onChange(o.id)}
          className={clsx(
            'flex items-center justify-center gap-2 rounded-2xl border-2 px-4 py-3 text-sm font-semibold transition disabled:opacity-50',
            value === o.id ? 'border-brand-500 bg-brand-500/10' : 'border-ink-200 hover:border-ink-300 dark:border-white/10 dark:hover:border-white/20',
          )}
        >
          <span aria-hidden>{o.icon}</span> {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange(v: boolean): void; label: ReactNode; description?: ReactNode; disabled?: boolean }) {
  return (
    <label className={clsx('flex cursor-pointer items-start justify-between gap-4 py-3', disabled && 'cursor-not-allowed opacity-50')}>
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {description && <span className="mt-0.5 block text-sm text-ink-500 dark:text-ink-400">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={clsx('relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition', checked ? 'bg-gradient-to-r from-brand-500 to-violet-500' : 'bg-ink-200 dark:bg-white/15')}
      >
        <span className={clsx('absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all', checked ? 'left-6' : 'left-1')} />
      </button>
    </label>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={clsx('inline-block h-5 w-5 animate-spin rounded-full border-2 border-current border-r-transparent', className)} aria-label="Loading" />;
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-500 dark:text-ink-400">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-500">{icon}</div>
      <h3 className="font-semibold">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-ink-500 dark:text-ink-400">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('animate-shimmer rounded-xl bg-[linear-gradient(90deg,theme(colors.ink.100),theme(colors.ink.200),theme(colors.ink.100))] bg-[length:200%_100%] dark:bg-[linear-gradient(90deg,rgba(255,255,255,.04),rgba(255,255,255,.09),rgba(255,255,255,.04))]', className)} />;
}
