import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth';

const ENTRIES = [
  { to: 'import', label: 'Import' },
  { to: 'categories', label: 'Categories' },
  { to: 'rules', label: 'Rules' },
  { to: 'settings', label: 'Settings' },
  { to: 'users', label: 'Users', ownerOnly: true },
  { to: 'export', label: 'Export' },
];

export function OtherMenu() {
  const { user } = useAuth();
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
    </>
  );
}
