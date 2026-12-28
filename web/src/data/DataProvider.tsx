import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/useAuth';
import type { OfflineQueue } from './offlineQueue';
import { type Api, DataContext } from './useData';

interface Props {
  api: Api;
  queue: OfflineQueue;
  // Removes another account's cached data. main.tsx passes one that also clears the stored copy.
  clearCache?: () => unknown;
  saveCache?: () => Promise<void>;
  children: ReactNode;
}

export function DataProvider({ api, queue, clearCache, saveCache, children }: Props) {
  const { status, user } = useAuth();
  const client = useQueryClient();
  const [owner, setOwner] = useState<string | null>(null);
  const email = user?.email ?? null;
  // Nothing local is shown until it is known to be this account's, offline included.
  const claimed = email === null || owner === email;
  const ready = status === 'ready' && email !== null && claimed;
  const ops = useSyncExternalStore(queue.subscribe, queue.snapshot);

  useEffect(() => {
    if (!email) return;
    let current = true;
    void queue
      .claim(email, clearCache ?? (() => client.clear()))
      // Without local storage the owner cannot be checked, so nothing cached is kept.
      .catch(() => client.clear())
      .then(() => {
        if (current) setOwner(email);
      });
    return () => {
      current = false;
    };
  }, [clearCache, client, email, queue]);

  useEffect(() => {
    if (!ready) return;
    const flush = () => void queue.flush();
    const onVisible = () => {
      if (document.visibilityState === 'visible') flush();
    };
    flush();
    window.addEventListener('online', flush);
    window.addEventListener('focus', flush);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', flush);
      window.removeEventListener('focus', flush);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [queue, ready]);

  // A backed-off op has no other trigger. The timer is set again only when the deadline changes,
  // so an overdue op that meets a network failure waits for the next event instead of spinning.
  const due = ops.filter((op) => op.status === 'pending' && op.attempts > 0).map((op) => op.nextAttemptAt);
  const deadline = due.length > 0 ? Math.min(...due) : null;
  useEffect(() => {
    if (!ready || deadline === null) return;
    const timer = setTimeout(() => void queue.flush(), Math.max(0, deadline - Date.now()) + 10);
    return () => clearTimeout(timer);
  }, [deadline, queue, ready]);

  const value = useMemo(() => ({ api, queue, ready, saveCache }), [api, queue, ready, saveCache]);
  return <DataContext.Provider value={value}>{claimed ? children : null}</DataContext.Provider>;
}
