import { Link } from 'react-router-dom';
import { Logo } from '../components/ui';

export function NotFoundPage() {
  return (
    <div className="mesh-bg flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
      <Logo />
      <h1 className="font-display text-6xl font-extrabold gradient-text">404</h1>
      <p className="text-ink-500">This page got lost in translation.</p>
      <Link to="/" className="btn-primary">
        Back home
      </Link>
    </div>
  );
}
