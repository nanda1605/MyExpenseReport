import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { type Auth, AuthContext } from '../auth/useAuth';
import { DataProvider } from '../data/DataProvider';
import { createOfflineQueue } from '../data/offlineQueue';
import { createAppQueryClient, onSentToCache } from '../data/queryClient';
import { partner1 } from './auth';
import { memoryStore } from './data';

const empty = (action: string) => (action === 'listShares' ? { securities: [], trades: [] } : []);

export function dataFakes(handler: (action: string, payload: never) => unknown = empty) {
  const call = vi.fn(async (action: string, payload?: unknown) => handler(action, payload as never));
  const api = { call: call as <T>(action: string, payload?: unknown) => Promise<T> };
  const onAuthError = vi.fn();
  const client: QueryClient = createAppQueryClient(onAuthError);
  const queue = createOfflineQueue(memoryStore(), api, { onAuthError, onSent: onSentToCache(client) });
  return { api, call, client, queue, onAuthError };
}

export function renderData(ui: ReactNode, fakes = dataFakes(), auth: Partial<Auth> = {}, saveCache?: () => Promise<void>) {
  const value: Auth = {
    status: 'ready',
    user: partner1,
    token: 't',
    error: null,
    signIn: () => {},
    signOut: () => {},
    markExpired: () => {},
    markForbidden: () => {},
    ...auth,
  };
  const tree = (change: Partial<Auth>) => (
    <AuthContext.Provider value={{ ...value, ...change }}>
      <QueryClientProvider client={fakes.client}>
        <DataProvider api={fakes.api} queue={fakes.queue} saveCache={saveCache}>
          {ui}
        </DataProvider>
      </QueryClientProvider>
    </AuthContext.Provider>
  );
  const view = render(tree({}));
  return { ...fakes, view, setAuth: (change: Partial<Auth>) => view.rerender(tree(change)) };
}
