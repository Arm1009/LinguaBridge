import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Home, Users, History, Languages, UserRound, Sparkles, LogOut, Moon, Sun, WifiOff } from 'lucide-react';
import clsx from 'clsx';
import { Avatar, Logo } from './ui';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useSocket } from '../context/SocketContext';

const NAV = [
  { to: '/app', label: 'Home', icon: Home, end: true },
  { to: '/app/contacts', label: 'Contacts', icon: Users },
  { to: '/app/history', label: 'History', icon: History },
  { to: '/app/settings', label: 'Languages', icon: Languages },
  { to: '/app/profile', label: 'Profile', icon: UserRound },
];

export function AppShell() {
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const { connected } = useSocket();
  const navigate = useNavigate();

  return (
    <div className="min-h-dvh lg:pl-72">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 flex-col border-r border-ink-200/70 bg-white/70 px-5 py-6 backdrop-blur-xl dark:border-white/[.06] dark:bg-ink-950/70 lg:flex">
        <Logo className="px-2" />
        <nav className="mt-10 flex flex-1 flex-col gap-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                clsx('flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium transition', isActive ? 'bg-brand-500/10 text-brand-600 dark:bg-white/[.07] dark:text-white' : 'text-ink-600 hover:bg-ink-100 dark:text-ink-400 dark:hover:bg-white/5 dark:hover:text-ink-100')
              }
            >
              <Icon className="h-[18px] w-[18px]" />
              {label}
            </NavLink>
          ))}
          <NavLink to="/pricing" className="mt-4 flex items-center gap-3 rounded-2xl bg-gradient-to-r from-brand-500/10 via-violet-500/10 to-fuchsia-500/10 px-3.5 py-3 text-sm font-semibold text-violet-700 dark:text-violet-300">
            <Sparkles className="h-[18px] w-[18px]" />
            {user?.plan === 'FREE' ? 'Upgrade to Pro' : `${user?.plan} plan`}
          </NavLink>
        </nav>
        <div className="flex items-center gap-3 rounded-2xl border border-ink-200/70 p-3 dark:border-white/[.07]">
          <Avatar name={user!.name} src={user!.avatarUrl} size={38} online={connected} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{user!.name}</div>
            <div className="truncate text-xs text-ink-500">{user!.email}</div>
          </div>
          <button onClick={toggle} className="rounded-xl p-2 text-ink-500 hover:bg-ink-100 dark:hover:bg-white/5" aria-label="Toggle theme">
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            onClick={async () => {
              await logout();
              navigate('/');
            }}
            className="rounded-xl p-2 text-ink-500 hover:bg-ink-100 dark:hover:bg-white/5"
            aria-label="Log out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-ink-200/60 bg-white/80 px-4 py-3 backdrop-blur-xl dark:border-white/[.06] dark:bg-ink-950/80 lg:hidden">
        <Logo />
        <div className="flex items-center gap-1">
          <button onClick={toggle} className="rounded-xl p-2 text-ink-500" aria-label="Toggle theme">
            {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
          <NavLink to="/pricing" className="rounded-xl p-2 text-violet-500" aria-label="Pricing">
            <Sparkles className="h-5 w-5" />
          </NavLink>
        </div>
      </header>

      {!connected && (
        <div className="sticky top-[61px] z-20 flex items-center justify-center gap-2 bg-amber-500/90 px-4 py-1.5 text-xs font-medium text-white lg:top-0">
          <WifiOff className="h-3.5 w-3.5" /> Connecting to LinguaBridge…
        </div>
      )}

      <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-6 sm:px-6 lg:px-10 lg:pb-12 lg:pt-10">
        <Outlet />
      </main>

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-ink-200/60 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl dark:border-white/[.06] dark:bg-ink-950/90 lg:hidden">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => clsx('flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium', isActive ? 'text-brand-600 dark:text-white' : 'text-ink-500')}>
            <Icon className="h-5 w-5" />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
