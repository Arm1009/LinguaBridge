import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, UserMinus, UserPlus, Users, Check } from 'lucide-react';
import clsx from 'clsx';
import { api } from '../lib/api';
import type { UserSummary } from '../lib/types';
import { useToast } from '../context/ToastContext';
import { useSocket } from '../context/SocketContext';
import { EmptyState, PageHeader, Skeleton, Spinner } from '../components/ui';
import { PersonRow } from '../components/PersonRow';

export function ContactsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'find' ? 'find' : 'contacts';
  const toast = useToast();
  const { presence } = useSocket();
  const [contacts, setContacts] = useState<UserSummary[] | null>(null);
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UserSummary[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadContacts = useCallback(() => {
    api.get<{ contacts: UserSummary[] }>('/api/contacts').then((r) => setContacts(r.contacts)).catch((e) => toast(e.message, 'error'));
  }, [toast]);
  useEffect(loadContacts, [loadContacts]);

  // Debounced people search
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults(null);
      return;
    }
    setSearching(true);
    const t = setTimeout(() => {
      api
        .get<{ users: UserSummary[] }>(`/api/users/search?q=${encodeURIComponent(q)}`)
        .then((r) => setResults(r.users))
        .catch((e) => toast(e.message, 'error'))
        .finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(t);
  }, [query, toast]);

  const add = async (u: UserSummary) => {
    setBusyId(u.id);
    try {
      await api.post('/api/contacts', { userId: u.id });
      setResults((r) => r?.map((x) => (x.id === u.id ? { ...x, isContact: true } : x)) ?? null);
      loadContacts();
      toast(`${u.name} added to your contacts`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (u: UserSummary) => {
    if (!confirm(`Remove ${u.name} from your contacts?`)) return;
    setBusyId(u.id);
    try {
      await api.del(`/api/contacts/${u.id}`);
      setContacts((c) => c?.filter((x) => x.id !== u.id) ?? null);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const visible = (contacts ?? [])
    .filter((c) => c.name.toLowerCase().includes(filter.toLowerCase()))
    .map((c) => ({ ...c, online: presence[c.id] ?? c.online }))
    .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));

  return (
    <div className="animate-fade-up">
      <PageHeader title="Contacts" subtitle="Call anyone. They'll read you in their own language." />
      <div className="mb-5 inline-flex rounded-2xl bg-ink-100 p-1 dark:bg-white/5">
        {(['contacts', 'find'] as const).map((t) => (
          <button key={t} onClick={() => setParams(t === 'find' ? { tab: 'find' } : {})} className={clsx('rounded-xl px-4 py-2 text-sm font-semibold transition', tab === t ? 'bg-white text-ink-900 shadow-sm dark:bg-white/10 dark:text-white' : 'text-ink-500')}>
            {t === 'contacts' ? `My contacts${contacts ? ` (${contacts.length})` : ''}` : 'Find people'}
          </button>
        ))}
      </div>

      {tab === 'contacts' ? (
        <div className="card p-3 sm:p-4">
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input className="input pl-11" placeholder="Filter contacts" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </div>
          {!contacts ? (
            <div className="space-y-3 p-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}</div>
          ) : visible.length ? (
            visible.map((c) => (
              <PersonRow
                key={c.id}
                person={c}
                actions={
                  <button onClick={() => remove(c)} disabled={busyId === c.id} className="btn-ghost !px-3" aria-label={`Remove ${c.name}`} title="Remove contact">
                    <UserMinus className="h-4 w-4" />
                  </button>
                }
              />
            ))
          ) : (
            <EmptyState icon={<Users className="h-6 w-6" />} title={filter ? 'No matches' : 'Your contact list is empty'} text={filter ? 'Try a different name.' : 'Search for people by their name or exact email address.'} action={!filter && <button onClick={() => setParams({ tab: 'find' })} className="btn-primary">Find people</button>} />
          )}
        </div>
      ) : (
        <div className="card p-3 sm:p-4">
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input className="input pl-11" placeholder="Search by name or email" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
            {searching && <Spinner className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-500" />}
          </div>
          {results === null ? (
            <EmptyState icon={<Search className="h-6 w-6" />} title="Find people worldwide" text="Type at least 2 characters of a name, or an exact email address." />
          ) : results.length ? (
            results.map((u) => (
              <PersonRow
                key={u.id}
                person={u}
                showCall={!!u.isContact}
                actions={
                  u.isContact ? (
                    <span className="hidden items-center gap-1 text-xs font-medium text-emerald-600 sm:flex">
                      <Check className="h-4 w-4" /> Contact
                    </span>
                  ) : (
                    <button onClick={() => add(u)} disabled={busyId === u.id} className="btn-secondary !px-4">
                      {busyId === u.id ? <Spinner className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />} Add
                    </button>
                  )
                }
              />
            ))
          ) : (
            <EmptyState icon={<Search className="h-6 w-6" />} title="No one found" text="Check the spelling, or ask your friend for the email they signed up with." />
          )}
        </div>
      )}
    </div>
  );
}
