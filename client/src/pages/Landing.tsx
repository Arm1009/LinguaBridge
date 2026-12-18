import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { ArrowRight, AudioLines, Globe2, Languages, Lock, Mic, PhoneOff, ShieldCheck, Sparkles, Video, Zap } from 'lucide-react';
import { Logo } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { LANGUAGES } from '@shared/languages';
import { Moon, Sun } from 'lucide-react';

// Illustrative marketing visual only (the product itself never shows canned translations).
const SHOWCASE = [
  { who: 'Anahit', flag: '🇦🇲', original: 'Բարև, ինչպե՞ս ես։', translated: '你好，你好吗？' },
  { who: 'Wei', flag: '🇨🇳', original: '你好，我很好。', translated: 'Բարև, ես լավ եմ։' },
];

function HeroVisual() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % SHOWCASE.length), 3200);
    return () => clearInterval(t);
  }, []);
  const s = SHOWCASE[i]!;
  return (
    <div className="relative mx-auto w-full max-w-xl animate-float">
      <div className="absolute -inset-6 rounded-[3rem] bg-gradient-to-tr from-brand-500/30 via-violet-500/20 to-fuchsia-500/30 blur-3xl" />
      <div className="relative aspect-[4/5] overflow-hidden rounded-[2.25rem] border border-white/10 bg-gradient-to-br from-ink-800 via-ink-900 to-black shadow-2xl sm:aspect-[5/4]">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(106,140,255,.35),transparent_45%),radial-gradient(circle_at_80%_70%,rgba(236,72,153,.25),transparent_50%)]" />
        <div className="absolute left-5 top-5 flex items-center gap-2 rounded-full glass px-3 py-1.5 text-xs font-medium text-white">
          <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" /> Live translation · 12:48
        </div>
        <div className="absolute right-5 top-5 h-28 w-20 overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-br from-amber-300/40 to-rose-400/40 sm:h-32 sm:w-24" />
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="flex h-28 w-28 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 to-indigo-500 text-4xl font-bold text-white shadow-2xl sm:h-32 sm:w-32">{s.who[0]}</div>
        </div>
        <div key={i} className="absolute inset-x-4 bottom-24 animate-fade-up rounded-2xl glass p-4 text-white">
          <div className="text-xs text-white/60">
            {s.flag} {s.who} · original
          </div>
          <div className="mt-1 text-sm text-white/70">{s.original}</div>
          <div className="mt-2 text-lg font-semibold sm:text-xl">{s.translated}</div>
        </div>
        <div className="absolute inset-x-0 bottom-5 flex justify-center gap-3">
          {[Mic, Video, Languages].map((I, k) => (
            <div key={k} className="flex h-11 w-11 items-center justify-center rounded-full glass text-white">
              <I className="h-5 w-5" />
            </div>
          ))}
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-rose-500 text-white">
            <PhoneOff className="h-5 w-5" />
          </div>
        </div>
      </div>
    </div>
  );
}

const FEATURES = [
  { icon: Zap, title: 'Real-time streaming', text: 'Speech is recognized while you talk. Subtitles appear word by word, then settle into a final translation, usually within a second.' },
  { icon: Languages, title: 'Both directions at once', text: 'Each participant speaks their own language and reads the other in theirs. Nobody has to switch languages or take turns translating.' },
  { icon: AudioLines, title: 'Optional AI voice', text: 'Prefer listening? Turn on neural voice translation to hear the other person in your language, with natural intonation.' },
  { icon: Video, title: 'HD video calling', text: 'Peer-to-peer WebRTC with echo cancellation, noise suppression and automatic reconnection when your network changes.' },
  { icon: ShieldCheck, title: 'Private by design', text: 'Video and audio are end-to-end encrypted (DTLS-SRTP) between you. Translation audio streams over TLS and is never stored.' },
  { icon: Globe2, title: 'Built to grow', text: 'Armenian, Chinese and 8 more languages today. Adding another language takes one line of configuration.' },
];

export function LandingPage() {
  const { user } = useAuth();
  const { theme, toggle } = useTheme();
  return (
    <div className="mesh-bg min-h-dvh overflow-x-hidden">
      <header className="sticky top-0 z-40 border-b border-transparent backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6">
          <Logo />
          <nav className="flex items-center gap-1 sm:gap-2">
            <a href="#features" className="btn-ghost hidden sm:inline-flex">Features</a>
            <Link to="/pricing" className="btn-ghost hidden sm:inline-flex">Pricing</Link>
            <button onClick={toggle} className="btn-ghost !px-3" aria-label="Toggle theme">
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            {user ? (
              <Link to="/app" className="btn-primary">Open app</Link>
            ) : (
              <>
                <Link to="/login" className="btn-ghost">Log in</Link>
                <Link to="/signup" className="btn-primary hidden sm:inline-flex">Get started</Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <section className="mx-auto grid max-w-7xl items-center gap-14 px-4 pb-20 pt-10 sm:px-6 lg:grid-cols-2 lg:pt-20">
        <div className="animate-fade-up">
          <div className="inline-flex items-center gap-2 rounded-full border border-brand-500/20 bg-brand-500/10 px-3 py-1 text-xs font-semibold text-brand-600 dark:text-brand-300">
            <Sparkles className="h-3.5 w-3.5" /> AI-powered universal translator
          </div>
          <h1 className="mt-6 font-display text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-6xl">
            Speak your language.
            <br />
            <span className="gradient-text">Be understood everywhere.</span>
          </h1>
          <p className="mt-6 max-w-lg text-lg text-ink-600 dark:text-ink-300">
            LinguaBridge translates video calls live. Speak Armenian and your friend reads Chinese, while they speak Chinese and you read Armenian, both at the same time and with no interpreter.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to={user ? '/app' : '/signup'} className="btn-primary px-6 py-3.5 text-base">
              Start a free call <ArrowRight className="h-4 w-4" />
            </Link>
            <a href="#how" className="btn-secondary px-6 py-3.5 text-base">How it works</a>
          </div>
          <div className="mt-10 flex flex-wrap gap-2">
            {LANGUAGES.map((l) => (
              <span key={l.code} className="rounded-full border border-ink-200/80 bg-white/70 px-3 py-1 text-sm dark:border-white/10 dark:bg-white/5">
                {l.flag} {l.nativeName}
              </span>
            ))}
          </div>
        </div>
        <HeroVisual />
      </section>

      <section id="how" className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <h2 className="text-center font-display text-3xl font-bold tracking-tight sm:text-4xl">Three steps. Zero language barrier.</h2>
        <div className="mt-12 grid gap-5 md:grid-cols-3">
          {[
            ['01', 'Pick your language', 'Choose the language you speak and the language you want to read. Or let the AI auto-detect what you speak.'],
            ['02', 'Call anyone', 'Find people by name or email, add them as contacts, and start a high-definition video call with one tap.'],
            ['03', 'Just talk', 'Speak naturally. Your words are recognized, translated and shown to the other person as live subtitles in their language.'],
          ].map(([n, t, d]) => (
            <div key={n} className="card p-7">
              <div className="font-display text-sm font-bold gradient-text">{n}</div>
              <h3 className="mt-3 text-lg font-semibold">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-500 dark:text-ink-400">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="features" className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="card group p-7 transition hover:-translate-y-0.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-violet-500 text-white shadow-glow">
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="mt-5 font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-500 dark:text-ink-400">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 pb-24 sm:px-6">
        <div className="relative overflow-hidden rounded-[2.5rem] bg-gradient-to-br from-brand-600 via-violet-600 to-fuchsia-600 px-6 py-16 text-center text-white sm:px-16">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_0%,rgba(255,255,255,.25),transparent_40%)]" />
          <h2 className="relative font-display text-3xl font-bold sm:text-4xl">The world is waiting to talk to you.</h2>
          <p className="relative mx-auto mt-4 max-w-xl text-white/80">Create a free account in seconds and make your first translated call today.</p>
          <Link to={user ? '/app' : '/signup'} className="btn relative mt-8 bg-white px-7 py-3.5 text-base text-ink-900 hover:bg-white/90">
            Get started free <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <footer className="border-t border-ink-200/60 py-8 dark:border-white/[.06]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 text-sm text-ink-500 sm:px-6">
          <Logo />
          <span className="flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5" /> Encrypted calls · © {new Date().getFullYear()} LinguaBridge
          </span>
        </div>
      </footer>
    </div>
  );
}
