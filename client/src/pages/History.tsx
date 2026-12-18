import { useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, History as HistoryIcon, PhoneMissed, Video } from 'lucide-react';
import clsx from 'clsx';
import { api } from '../lib/api';
import type { CallRecord } from '../lib/types';
import { formatDuration, relativeTime } from '../lib/format';
import { Avatar, EmptyState, LanguageBadge, PageHeader, Skeleton } from '../components/ui';
import { useCall } from '../context/CallContext';
import { useOnline } from '../context/SocketContext';

function statusLabel(c: CallRecord): { text: string; missed: boolean } {
  if (c.status === 'COMPLETED') return { text: formatDuration(c.durationSec), missed: false };
  if (c.direction === 'incoming' && (c.status === 'MISSED' || c.status === 'CANCELED')) return { text: 'Missed', missed: true };
  if (c.status === 'DECLINED') return { text: c.direction === 'incoming' ? 'Declined' : 'Not answered', missed: c.direction === 'outgoing' };
  if (c.status === 'MISSED') return { text: 'No answer', missed: false };
  if (c.status === 'FAILED') return { text: 'Failed', missed: true };
  return { text: 'Canceled', missed: false };
}

export function CallRow({ call, compact }: { call: CallRecord; compact?: boolean }) {
  const { startCall, phase } = useCall();
  const online = useOnline(call.peer.id, call.peer.online);
  const s = statusLabel(call);
  const DirIcon = s.missed ? PhoneMissed : call.direction === 'incoming' ? ArrowDownLeft : ArrowUpRight;
  return (
    <div className="flex items-center gap-3 rounded-2xl px-3 py-2.5 transition hover:bg-ink-50 dark:hover:bg-white/[.03]">
      <Avatar name={call.peer.name} src={call.peer.avatarUrl} size={compact ? 38 : 44} online={online} />
      <div className="min-w-0 flex-1">
        <div className={clsx('truncate text-sm font-semibold', s.missed && 'text-rose-500')}>{call.peer.name}</div>
        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-500">
          <DirIcon className={clsx('h-3.5 w-3.5', s.missed ? 'text-rose-500' : 'text-emerald-500')} />
          {s.text} · {relativeTime(call.createdAt)}
        </div>
      </div>
      {!compact && (
        <div className="hidden items-center gap-1.5 md:flex">
          <LanguageBadge code={call.myLanguage} />
          <span className="text-ink-400">⇄</span>
          <LanguageBadge code={call.peerLanguage ?? call.peer.nativeLanguage} />
        </div>
      )}
      <button onClick={() => startCall(call.peer)} disabled={!online || phase !== 'idle'} className="rounded-full p-2.5 text-brand-500 transition hover:bg-brand-500/10 disabled:text-ink-300 dark:disabled:text-ink-600" aria-label={`Call ${call.peer.name}`}>
        <Video className="h-5 w-5" />
      </button>
    </div>
  );
}

export function HistoryPage() {
  const [calls, setCalls] = useState<CallRecord[] | null>(null);
  const [filter, setFilter] = useState<'all' | 'missed'>('all');
  useEffect(() => {
    api.get<{ calls: CallRecord[] }>('/api/calls?limit=100').then((r) => setCalls(r.calls)).catch(() => setCalls([]));
  }, []);
  const list = calls?.filter((c) => filter === 'all' || statusLabel(c).missed) ?? null;

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Call history"
        subtitle="Your recent translated conversations."
        action={
          <div className="inline-flex rounded-2xl bg-ink-100 p-1 dark:bg-white/5">
            {(['all', 'missed'] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)} className={clsx('rounded-xl px-4 py-1.5 text-sm font-semibold capitalize', filter === f ? 'bg-white shadow-sm dark:bg-white/10' : 'text-ink-500')}>
                {f}
              </button>
            ))}
          </div>
        }
      />
      <div className="card p-3 sm:p-4">
        {!list ? (
          <div className="space-y-3 p-2">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14" />)}</div>
        ) : list.length ? (
          list.map((c) => <CallRow key={c.id} call={c} />)
        ) : (
          <EmptyState icon={<HistoryIcon className="h-6 w-6" />} title={filter === 'missed' ? 'No missed calls' : 'No calls yet'} text="Calls you make and receive will show up here." />
        )}
      </div>
    </div>
  );
}
