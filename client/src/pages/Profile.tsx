import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Camera, Sparkles } from 'lucide-react';
import { Avatar, LanguageBadge, PageHeader, Spinner } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import type { Me } from '../lib/types';

export function ProfilePage() {
  const { user, update, setUser } = useAuth();
  const toast = useToast();
  const u = user!;
  const [name, setName] = useState(u.name);
  const [bio, setBio] = useState(u.bio ?? '');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await update({ name, bio: bio.trim() || null });
      toast('Profile updated', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) return toast('Image must be smaller than 3 MB', 'error');
    const form = new FormData();
    form.append('avatar', file);
    setUploading(true);
    try {
      const r = await api.upload<{ user: Me }>('/api/users/me/avatar', form);
      setUser(r.user);
      toast('Photo updated', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="animate-fade-up">
      <PageHeader title="Profile" subtitle="How other people see you on LinguaBridge." />
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card flex flex-col items-center p-7 text-center">
          <div className="relative">
            <Avatar name={u.name} src={u.avatarUrl} size={120} />
            <button onClick={() => fileRef.current?.click()} disabled={uploading} className="absolute bottom-1 right-1 flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-violet-500 text-white shadow-glow ring-4 ring-white dark:ring-ink-900" aria-label="Change photo">
              {uploading ? <Spinner className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
            </button>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          </div>
          <h2 className="mt-5 font-display text-xl font-bold">{u.name}</h2>
          <p className="text-sm text-ink-500">{u.email}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <LanguageBadge code={u.nativeLanguage} />
          </div>
          <div className="mt-6 w-full rounded-2xl bg-gradient-to-r from-brand-500/10 via-violet-500/10 to-fuchsia-500/10 p-4 text-left">
            <div className="text-xs font-semibold uppercase tracking-wide text-ink-500">Current plan</div>
            <div className="mt-1 flex items-center justify-between">
              <span className="font-display text-lg font-bold">{u.plan === 'FREE' ? 'Free' : u.plan === 'PRO' ? 'Pro' : 'Team'}</span>
              <Link to="/pricing" className="flex items-center gap-1 text-sm font-semibold text-violet-600 dark:text-violet-300">
                <Sparkles className="h-4 w-4" /> Plans
              </Link>
            </div>
          </div>
          <p className="mt-4 text-xs text-ink-400">Member since {new Date(u.createdAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</p>
        </section>

        <form onSubmit={submit} className="card space-y-5 p-6 sm:p-7 lg:col-span-2">
          <div>
            <label className="label" htmlFor="name">Display name</label>
            <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={60} />
          </div>
          <div>
            <label className="label" htmlFor="bio">About you</label>
            <textarea id="bio" className="input min-h-[120px] resize-y" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={280} placeholder="Say hello to the world in your own language…" />
            <div className="mt-1 text-right text-xs text-ink-400">{bio.length}/280</div>
          </div>
          <div>
            <label className="label">Email</label>
            <input className="input opacity-60" value={u.email} disabled />
          </div>
          <div className="flex justify-end gap-3">
            <Link to="/app/settings" className="btn-secondary">Language settings</Link>
            <button className="btn-primary" disabled={saving || (name === u.name && bio === (u.bio ?? ''))}>
              {saving ? <Spinner className="h-4 w-4" /> : 'Save changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
