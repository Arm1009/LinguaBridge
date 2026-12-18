import type { ReactNode } from 'react';
import { Video } from 'lucide-react';
import { Avatar, LanguageBadge } from './ui';
import { useOnline } from '../context/SocketContext';
import { useCall } from '../context/CallContext';
import { relativeTime } from '../lib/format';
import type { UserSummary } from '../lib/types';

export function PersonRow({ person, actions, showCall = true }: { person: UserSummary; actions?: ReactNode; showCall?: boolean }) {
  const online = useOnline(person.id, person.online);
  const { startCall, phase } = useCall();
  return (
    <div className="flex items-center gap-3 rounded-2xl px-3 py-3 transition hover:bg-ink-50 dark:hover:bg-white/[.03] sm:gap-4">
      <Avatar name={person.name} src={person.avatarUrl} size={46} online={online} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{person.name}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink-500">
          <LanguageBadge code={person.nativeLanguage} />
          <span>{online ? <span className="text-emerald-600 dark:text-emerald-400">Online</span> : person.lastSeenAt ? `Seen ${relativeTime(person.lastSeenAt)}` : 'Offline'}</span>
        </div>
      </div>
      {actions}
      {showCall && (
        <button
          onClick={() => startCall({ id: person.id, name: person.name, avatarUrl: person.avatarUrl, nativeLanguage: person.nativeLanguage })}
          disabled={!online || phase !== 'idle'}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-violet-500 text-white shadow-glow transition hover:brightness-110 disabled:from-ink-200 disabled:to-ink-200 disabled:text-ink-400 disabled:shadow-none dark:disabled:from-white/10 dark:disabled:to-white/10"
          aria-label={`Video call ${person.name}`}
          title={online ? `Call ${person.name}` : `${person.name} is offline`}
        >
          <Video className="h-5 w-5" />
        </button>
      )}
    </div>
  );
}
