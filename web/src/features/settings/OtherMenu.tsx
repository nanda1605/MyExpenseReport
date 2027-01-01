import { Link } from 'react-router-dom';
import { GoogleButton } from '../../auth/GoogleButton';
import { useAuth } from '../../auth/useAuth';

const ENTRIES = [
  { to: 'budget', label: 'Budget' },
  { to: 'import', label: 'Import' },
  { to: 'categories', label: 'Categories' },
  { to: 'rules', label: 'Rules' },
  { to: 'settings', label: 'Settings' },
  { to: 'users', label: 'Users', ownerOnly: true },
  { to: 'export', label: 'Export' },
];

export function OtherMenu() {
  const { status, user, signOut } = useAuth();
  const isOwner = user?.role === 'owner';

  return (
    <>
      <h1 className="text-2xl font-semibold">Other</h1>
      <ul className="mt-4 rounded-lg bg-surface">
        {ENTRIES.filter((entry) => isOwner || !entry.ownerOnly).map(({ to, label }) => (
          <li key={to}>
            <Link to={to} className="flex min-h-12 items-center px-4">
              {label}
            </Link>
          </li>
        ))}
      </ul>
      {/* The only place in the app to sign in or out. */}
      <div className="mt-4 flex flex-col items-center gap-2">
        {status === 'expired' && <GoogleButton />}
        <button type="button" onClick={signOut} className="min-h-12 w-full rounded-lg bg-surface px-4 font-medium text-accent">
          Sign out
        </button>
      </div>
    </>
  );
}
