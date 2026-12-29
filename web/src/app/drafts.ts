// What is being worked on, kept while the user is away signing in again (under Other).
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/useAuth';

// Held by the app shell for one signed-in user, so it goes on signing out.
export const DraftsContext = createContext<{ current: Map<string, unknown> }>({ current: new Map() });

// Gives what the screen of this name held when the sign-in expired under it, if it did.
export function useKept<T>(name: string): T | undefined {
  const drafts = useContext(DraftsContext);
  const [kept] = useState(() => drafts.current.get(name) as T | undefined);
  return kept;
}

// Keeps `value` on leaving the screen, but only if the sign-in has expired: the way to sign in again
// leads off the screen. Any other leaving starts afresh next time.
export function useKeep<T>(name: string, value: T) {
  const drafts = useContext(DraftsContext);
  const { status } = useAuth();
  const last = useRef({ status, value });
  useEffect(() => {
    last.current = { status, value };
  });
  useEffect(
    () => () => {
      if (last.current.status === 'expired') drafts.current.set(name, last.current.value);
      else drafts.current.delete(name);
    },
    [drafts, name],
  );
}
