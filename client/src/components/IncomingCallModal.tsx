import { Phone, PhoneOff } from 'lucide-react';
import { useCall } from '../context/CallContext';
import { Avatar, LanguageBadge } from './ui';

export function IncomingCallModal() {
  const { incoming, accept, decline } = useCall();
  if (!incoming) return null;
  const { from } = incoming;

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-ink-950/50 p-4 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-label={`Incoming call from ${from.name}`}>
      <div className="w-full max-w-sm animate-fade-up overflow-hidden rounded-[2rem] border border-white/10 bg-gradient-to-b from-ink-800 to-ink-950 p-8 text-center text-white shadow-2xl">
        <p className="text-xs font-semibold uppercase tracking-[.2em] text-brand-300">Incoming video call</p>
        <div className="relative mx-auto mt-8 flex h-28 w-28 items-center justify-center">
          <span className="absolute inset-0 animate-ring-pulse rounded-full bg-brand-500/40" />
          <span className="absolute inset-0 animate-ring-pulse rounded-full bg-violet-500/30 [animation-delay:.6s]" />
          <Avatar name={from.name} src={from.avatarUrl} size={112} className="relative" />
        </div>
        <h2 className="mt-6 font-display text-2xl font-bold">{from.name}</h2>
        <div className="mt-2 flex items-center justify-center gap-2 text-sm text-ink-300">
          speaks <LanguageBadge code={from.nativeLanguage} className="!bg-white/10 !text-white" />
        </div>
        <p className="mt-3 text-xs text-ink-400">Live translation will start automatically.</p>
        <div className="mt-8 flex items-center justify-center gap-10">
          <div className="flex flex-col items-center gap-2">
            <button onClick={decline} className="call-btn bg-rose-500 shadow-lg shadow-rose-500/30 hover:bg-rose-600" aria-label="Decline">
              <PhoneOff className="h-6 w-6" />
            </button>
            <span className="text-xs text-ink-400">Decline</span>
          </div>
          <div className="flex flex-col items-center gap-2">
            <button onClick={accept} className="call-btn animate-pulse bg-emerald-500 shadow-lg shadow-emerald-500/30 hover:bg-emerald-600" aria-label="Accept">
              <Phone className="h-6 w-6" />
            </button>
            <span className="text-xs text-ink-400">Accept</span>
          </div>
        </div>
      </div>
    </div>
  );
}
