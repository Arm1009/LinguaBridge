import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, Languages, PhoneCall, UserPlus, Users } from 'lucide-react';
import clsx from 'clsx';
import { api } from '../lib/api';
import type { CallRecord, Health, UserSummary } from '../lib/types';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { EmptyState, LanguageBadge, Skeleton } from '../components/ui';
import { PersonRow } from '../components/PersonRow';
import { CallRow } from './History';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export function DashboardPage() {
  const { user } = useAuth();
  const { presence } = useSocket();
  const [contacts, setContacts] = useState<UserSummary[] | null>(null);
  const [calls, setCalls] = useState<CallRecord[] | null>(null);
  const [stats, setStats] = useState<{ totalCalls: number; totalSeconds: number; contacts: number } | null>(null);
  const [health, setHealth] = useState<Health | null>(null);

  useEffect(() => {
    api.get<{ contacts: UserSummary[] }>('/api/contacts').then((r) => setContacts(r.contacts)).catch(() => setContacts([]));
    api.get<{ calls: CallRecord[] }>('/api/calls?limit=5').then((r) => setCalls(r.calls)).catch(() => setCalls([]));
    api.get<typeof stats>('/api/calls/stats').then(setStats).catch(() => {});
    fetch('/api/health').then((r) => r.json()).then(setHealth).catch(() => {});
  }, []);

  const online = contacts?.filter((c) => presence[c.id] ?? c.online) ?? [];
  const firstName = user!.name.split(' ')[0];

  return (
    <div className="animate-fade-up">
      <div className="relative mb-8 overflow-hidden rounded-[2rem] bg-gradient-to-br from-brand-600 via-violet-600 to-fuchsia-600 p-6 text-white sm:p-9">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_85%_0%,rgba(255,255,255,.25),transparent_45%)]" />
        <div className="relative">
          <p className="text-sm text-white/70">{greeting()},</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight sm:text-4xl">{firstName} 👋</h1>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-white/85">
            You speak <LanguageBadge code={user!.autoDetect ? 'auto' : user!.nativeLanguage} className="!bg-white/15 !text-white" /> and read
            <LanguageBadge code={user!.subtitleLanguage} className="!bg-white/15 !text-white" />
            <Link to="/app/settings" className="ml-1 underline-offset-2 hover:underline">Change</Link>
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to="/app/contacts" className="btn bg-white text-ink-900 hover:bg-white/90">
              <PhoneCall className="h-4 w-4" /> Start a call
            </Link>
            <Link to="/app/contacts?tab=find" className="btn bg-white/15 text-white hover:bg-white/25">
              <UserPlus className="h-4 w-4" /> Find people
            </Link>
          </div>
        </div>
      </div>

      {health && !health.translation.ready && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <b>Live translation isn't configured on this server.</b> Video calls work, but subtitles need Azure AI Speech and Translator keys. Set <code>AZURE_SPEECH_KEY</code>, <code>AZURE_SPEECH_REGION</code> and <code>AZURE_TRANSLATOR_KEY</code> in <code>.env</code> (see README).
          </div>
        </div>
      )}

      <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {[
          { label: 'Contacts', value: stats?.contacts, icon: Users },
          { label: 'Online now', value: contacts ? online.length : undefined, icon: CheckCircle2 },
          { label: 'Calls', value: stats?.totalCalls, icon: PhoneCall },
          { label: 'Minutes talked', value: stats ? Math.round(stats.totalSeconds / 60) : undefined, icon: Clock },
        ].map(({ label, value, icon: Icon }) => (
          <div key={label} className="card p-4 sm:p-5">
            <Icon className="h-5 w-5 text-brand-500" />
            <div className="mt-3 font-display text-2xl font-bold">{value ?? <Skeleton className="h-7 w-10" />}</div>
            <div className="text-xs text-ink-500">{label}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="card p-3 sm:p-4 lg:col-span-3">
          <div className="flex items-center justify-between px-3 pb-2 pt-2">
            <h2 className="font-semibold">Online contacts</h2>
            <Link to="/app/contacts" className="flex items-center gap-1 text-sm font-medium text-brand-600 dark:text-brand-300">
              All contacts <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          {!contacts ? (
            <div className="space-y-3 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}</div>
          ) : online.length ? (
            online.map((c) => <PersonRow key={c.id} person={c} />)
          ) : (
            <EmptyState icon={<Users className="h-6 w-6" />} title={contacts.length ? 'No contacts online right now' : 'No contacts yet'} text={contacts.length ? "We'll show people here as soon as they come online." : 'Find friends by name or email and add them to start calling.'} action={<Link to="/app/contacts?tab=find" className="btn-primary">Find people</Link>} />
          )}
        </section>

        <section className="card p-3 sm:p-4 lg:col-span-2">
          <div className="flex items-center justify-between px-3 pb-2 pt-2">
            <h2 className="font-semibold">Recent calls</h2>
            <Link to="/app/history" className="text-sm font-medium text-brand-600 dark:text-brand-300">See all</Link>
          </div>
          {!calls ? (
            <div className="space-y-3 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : calls.length ? (
            calls.map((c) => <CallRow key={c.id} call={c} compact />)
          ) : (
            <EmptyState icon={<Languages className="h-6 w-6" />} title="No calls yet" text="Your translated conversations will appear here." />
          )}
        </section>
      </div>

      {health?.translation.ready && (
        <p className={clsx('mt-6 flex items-center justify-center gap-2 text-xs text-ink-400')}>
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Translation engine online · {health.translation.speechToText.provider} + {health.translation.translation.provider}
        </p>
      )}
    </div>
  );
}
