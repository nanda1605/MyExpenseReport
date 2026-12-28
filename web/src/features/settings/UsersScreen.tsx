import { useIsMutating } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useAuth } from '../../auth/useAuth';
import { useAddUser, useSaveUser, useUsers } from '../../data/useReferenceData';
import { useData } from '../../data/useData';
import type { AppUser } from '../../domain/types';

// The server's rules.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL = 254;
const MAX_NAME = 50;
const DEFAULT_COLOR = '#0f766e';

const field = 'min-h-11 rounded border border-muted bg-surface px-3';

const NotAuthorised = () => <p>Not authorised. Only the owner can manage users.</p>;

function Users() {
  const { data: users, error } = useUsers();
  const save = useSaveUser();
  const adding = useAddUser();
  const { ready } = useData();
  // Includes a save started before the screen was left and opened again.
  const saves = useIsMutating({ mutationKey: ['saveUser'] });
  const adds = useIsMutating({ mutationKey: ['addUser'] });
  const busy = saves + adds > 0;
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [invalid, setInvalid] = useState<string | null>(null);
  const locked = busy || !ready;

  if (users === null) return <NotAuthorised />;
  if (!users) {
    return error ? (
      <p role="alert" className="text-expense">
        {error.message}
      </p>
    ) : (
      <p role="status" className="text-muted">
        {ready ? 'Loading…' : 'Connect to load the users.'}
      </p>
    );
  }

  const setActive = (user: AppUser) => {
    setInvalid(null);
    // Only what changes is sent, so nothing another owner changed is sent back over.
    adding.reset();
    save.mutate({ email: user.email, active: !user.active });
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (locked) return;
    const address = email.trim().toLowerCase();
    // The server checks again: the list may be out of date.
    const problem = !name.trim()
      ? 'Enter a name.'
      : address.length > MAX_EMAIL || !EMAIL.test(address)
        ? 'Enter a valid email address.'
        : users.some((u) => u.email.trim().toLowerCase() === address)
          ? 'This email is already in the list.'
          : null;
    setInvalid(problem);
    save.reset();
    adding.reset();
    if (problem) return;
    try {
      await adding.mutateAsync({ email: address, displayName: name.trim(), color });
    } catch {
      return; // shown below, and what was typed stays
    }
    setName('');
    setEmail('');
    setColor(DEFAULT_COLOR);
  };

  const failure = invalid ?? (save.error ?? adding.error)?.message;

  return (
    <>
      {!ready && <p className="text-muted">Connect to change the users.</p>}
      {failure && (
        <p role="alert" className="text-expense">
          {failure}
        </p>
      )}
      <ul aria-label="Users" className="rounded-lg bg-surface">
        {users.map((user, i) => (
          <li key={`${user.email}-${i}`} className="flex items-center gap-2 border-b border-bg px-3 py-1 last:border-0">
            <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: user.color }} />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{user.displayName}</span>
              <span className="block truncate text-sm text-muted">{user.email}</span>
              <span className="block text-sm text-muted">
                {user.role === 'owner' ? 'Owner' : 'Member'}
                {!user.active && ' · Inactive'}
              </span>
            </span>
            <button
              type="button"
              aria-label={`${user.active ? 'Deactivate' : 'Reactivate'} ${user.displayName}`}
              disabled={locked}
              onClick={() => setActive(user)}
              className="min-h-11 rounded px-2 text-accent disabled:opacity-40"
            >
              {user.active ? 'Deactivate' : 'Reactivate'}
            </button>
          </li>
        ))}
      </ul>
      {/* noValidate: the messages here are used instead of the browser's. */}
      <form onSubmit={add} noValidate className="flex flex-col gap-2">
        <h2 className="font-semibold">Add a user</h2>
        <label className="flex flex-col">
          <span className="text-sm text-muted">Name</span>
          <input value={name} maxLength={MAX_NAME} readOnly={busy} onChange={(e) => setName(e.target.value)} className={field} />
        </label>
        <label className="flex flex-col">
          <span className="text-sm text-muted">Email</span>
          <input
            type="email"
            value={email}
            maxLength={MAX_EMAIL}
            readOnly={busy}
            autoCapitalize="off"
            autoComplete="off"
            onChange={(e) => setEmail(e.target.value)}
            className={field}
          />
        </label>
        <label className="flex items-center justify-between">
          <span className="text-sm text-muted">Colour</span>
          <input type="color" value={color} disabled={busy} onChange={(e) => setColor(e.target.value)} className="h-11 w-16" />
        </label>
        <button type="submit" disabled={locked} className="min-h-11 rounded bg-accent px-4 font-medium text-surface disabled:opacity-50">
          Add user
        </button>
      </form>
    </>
  );
}

export function UsersScreen() {
  const { user } = useAuth();

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">Users</h1>
      {/* The server refuses a member too; this saves asking it. */}
      {user?.role === 'owner' ? <Users /> : <NotAuthorised />}
    </div>
  );
}
