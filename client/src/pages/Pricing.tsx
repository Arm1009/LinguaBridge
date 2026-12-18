import { Link } from 'react-router-dom';
import { Check, Sparkles } from 'lucide-react';
import clsx from 'clsx';
import { Logo } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import type { Plan } from '../lib/types';

const PLANS: Array<{ id: Plan; name: string; price: string; period: string; tagline: string; features: string[]; highlight?: boolean }> = [
  {
    id: 'FREE',
    name: 'Free',
    price: '$0',
    period: 'forever',
    tagline: 'For staying in touch with friends and family abroad.',
    features: ['Unlimited 1-to-1 video calls', '60 translated minutes / month', 'Live subtitles in 10 languages', 'Call history'],
  },
  {
    id: 'PRO',
    name: 'Pro',
    price: '$12',
    period: 'per month',
    tagline: 'For people who work and live across languages.',
    features: ['Everything in Free', 'Unlimited translated minutes', 'AI voice translation', 'Automatic language detection', 'Priority low-latency routing'],
    highlight: true,
  },
  {
    id: 'TEAM',
    name: 'Team',
    price: '$29',
    period: 'per seat / month',
    tagline: 'For international teams, clinics and support desks.',
    features: ['Everything in Pro', 'Admin console & SSO', 'Custom vocabulary', 'Data residency options', 'Dedicated support'],
  },
];

export function PricingPage() {
  const { user } = useAuth();
  return (
    <div className="mesh-bg min-h-dvh">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6">
        <Logo />
        <Link to={user ? '/app' : '/signup'} className="btn-secondary">{user ? 'Back to app' : 'Sign up'}</Link>
      </header>
      <div className="mx-auto max-w-6xl px-4 pb-24 pt-10 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <div className="inline-flex items-center gap-2 rounded-full bg-violet-500/10 px-3 py-1 text-xs font-semibold text-violet-600 dark:text-violet-300">
            <Sparkles className="h-3.5 w-3.5" /> Simple pricing
          </div>
          <h1 className="mt-5 font-display text-4xl font-extrabold tracking-tight sm:text-5xl">Break every language barrier</h1>
          <p className="mt-4 text-ink-500 dark:text-ink-400">Start free. Upgrade when you talk more.</p>
        </div>
        <div className="mt-14 grid gap-6 md:grid-cols-3">
          {PLANS.map((p) => {
            const current = user?.plan === p.id;
            return (
              <div key={p.id} className={clsx('card relative flex flex-col p-7', p.highlight && 'border-transparent ring-2 ring-violet-500 md:-translate-y-3')}>
                {p.highlight && <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-brand-500 to-fuchsia-500 px-3 py-1 text-xs font-bold text-white">Most popular</span>}
                <h2 className="font-display text-xl font-bold">{p.name}</h2>
                <p className="mt-1 text-sm text-ink-500">{p.tagline}</p>
                <div className="mt-6 flex items-baseline gap-1.5">
                  <span className="font-display text-4xl font-extrabold">{p.price}</span>
                  <span className="text-sm text-ink-500">{p.period}</span>
                </div>
                <ul className="mt-6 flex-1 space-y-3">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2.5 text-sm">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /> {f}
                    </li>
                  ))}
                </ul>
                {current ? (
                  <button className="btn-secondary mt-8" disabled>Current plan</button>
                ) : !user ? (
                  <Link to="/signup" className={clsx('mt-8', p.highlight ? 'btn-primary' : 'btn-secondary')}>Get started</Link>
                ) : p.id === 'FREE' ? (
                  <button className="btn-secondary mt-8" disabled>Included</button>
                ) : (
                  <button className={clsx('mt-8', p.highlight ? 'btn-primary' : 'btn-secondary')} disabled title="Billing is not enabled yet">
                    Coming soon
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <p className="mt-10 text-center text-xs text-ink-400">Paid plans launch soon. Usage limits are not enforced during the preview.</p>
      </div>
    </div>
  );
}
