// What the share screens have in common.
import { NavLink } from 'react-router-dom';
import { useData } from '../../data/useData';

export const field = 'min-h-11 w-full min-w-0 rounded border border-muted bg-surface px-3';
export const action = 'min-h-11 min-w-11 rounded px-2 text-accent disabled:opacity-40';
export const primary = 'min-h-12 rounded bg-accent px-4 font-medium text-surface disabled:opacity-50';
export const choice = (active: boolean) =>
  `min-h-11 flex-1 rounded-lg border bg-surface px-2 ${active ? 'border-accent font-semibold text-accent' : 'border-transparent'}`;

export const shortDate = (date: string) => date.split('-').reverse().join('.');

const tab = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 flex-1 items-center justify-center rounded-md font-semibold ${isActive ? 'bg-accent text-surface' : 'text-muted'}`;

export function SharesHeader() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Shares</h1>
      <nav aria-label="Shares" className="flex gap-1 rounded-lg bg-surface p-1">
        <NavLink to="/shares" end className={tab}>
          Portfolio
        </NavLink>
        <NavLink to="/shares/input" className={tab}>
          Input
        </NavLink>
      </nav>
    </>
  );
}

// In place of a screen whose shares are not there yet.
export function SharesWaiting({ error }: { error: Error | null }) {
  const { ready } = useData();
  return error ? (
    <p role="alert" className="text-expense">
      {error.message}
    </p>
  ) : (
    <p role="status" className="text-muted">
      {ready ? 'Loading…' : 'Connect to load the shares.'}
    </p>
  );
}
