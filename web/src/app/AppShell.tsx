import { NavLink, Outlet } from 'react-router-dom';
import { GoogleButton } from '../auth/GoogleButton';
import { useAuth } from '../auth/useAuth';
import { SyncBadge } from '../ui/SyncBadge';

const TABS = [
  { to: '/', label: 'Input' },
  { to: '/calendar', label: 'Calendar' },
  { to: '/report', label: 'Report' },
  { to: '/budget', label: 'Budget' },
  { to: '/other', label: 'Other' },
];

function FullScreen({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-4 text-center">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {children}
    </main>
  );
}

const Action = ({ onClick, children }: { onClick(): void; children: React.ReactNode }) => (
  <button type="button" onClick={onClick} className="min-h-11 rounded px-3 font-medium text-accent">
    {children}
  </button>
);

export function AppShell() {
  const { status, user, error, signIn, signOut } = useAuth();

  if (status === 'forbidden') {
    return (
      <FullScreen title="Not authorised">
        <p className="text-muted">This Google account is not on the list for this app.</p>
        <Action onClick={signOut}>Use another account</Action>
      </FullScreen>
    );
  }
  if (!user) {
    return (
      <FullScreen title="Expense Tracker">
        {status === 'checking' ? (
          <p role="status">Signing in…</p>
        ) : (
          <>
            {error && <p role="alert">{error}</p>}
            <GoogleButton />
          </>
        )}
      </FullScreen>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between gap-2 bg-surface px-4 py-1">
        <span className="truncate">{user.displayName}</span>
        <span className="ml-auto">
          <SyncBadge />
        </span>
        <Action onClick={signOut}>Sign out</Action>
      </header>
      {error && (
        <p role="alert" className="px-4 py-2">
          {error}
        </p>
      )}
      {status === 'offline' && (
        <div role="status" className="flex items-center justify-between gap-2 px-4 py-2 text-muted">
          <span>You're offline. Showing saved data.</span>
          <Action onClick={signIn}>Retry</Action>
        </div>
      )}
      {status === 'expired' && (
        <div className="flex flex-col items-center gap-2 px-4 py-2">
          <p role="status">Sign in again to save changes.</p>
          <GoogleButton />
        </div>
      )}
      <main className="flex-1 p-4">
        <Outlet />
      </main>
      <nav aria-label="Main" className="sticky bottom-0 flex bg-surface pb-[env(safe-area-inset-bottom)]">
        {TABS.map(({ to, label }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex min-h-12 flex-1 items-center justify-center text-sm ${isActive ? 'font-semibold text-accent' : 'text-muted'}`
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
