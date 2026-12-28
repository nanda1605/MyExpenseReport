import { createContext, useContext, useSyncExternalStore } from 'react';
import type { OfflineQueue } from './offlineQueue';

export interface Api {
  call: <T>(action: string, payload?: unknown) => Promise<T>;
}

interface Data {
  api: Api;
  queue: OfflineQueue;
  // Signed in, online, and the local data is this account's: requests may be sent.
  ready: boolean;
  // Writes the cached data to the device now.
  saveCache?: () => Promise<void>;
}

export const DataContext = createContext<Data | null>(null);

export function useData(): Data {
  const data = useContext(DataContext);
  if (!data) throw new Error('useData needs a DataProvider');
  return data;
}

export function useQueuedOps() {
  const { queue } = useData();
  return useSyncExternalStore(queue.subscribe, queue.snapshot);
}
