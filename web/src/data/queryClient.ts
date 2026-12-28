import { dehydrate, MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { type PersistedClient, persistQueryClient } from '@tanstack/react-query-persist-client';
import { ApiError } from '../api/client';
import { isCurrent, SIGN_IN_KEY } from '../auth/profileStore';
import type { Transaction } from '../domain/transaction';
import { type KeyValueStore, OWNER_KEY, type QueuedOp } from './offlineQueue';

const CACHE = 'cache';
// Bump when the shape of cached data changes, so old caches are dropped.
const CACHE_VERSION = 'v1';

export function createAppQueryClient(onAuthError: (code: 'UNAUTHENTICATED' | 'FORBIDDEN') => void) {
  const onError = (error: Error) => {
    if (error instanceof ApiError && (error.code === 'UNAUTHENTICATED' || error.code === 'FORBIDDEN')) {
      onAuthError(error.code);
    }
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({
      // Queued writes report their own auth errors (offlineQueue).
      onError: (error, _input, _result, mutation) => {
        // An owner who was demoted is still a user. If the account is gone altogether, the next
        // query says so.
        const demoted = mutation.meta?.ownerOnly && error instanceof ApiError && error.code === 'FORBIDDEN';
        if (!mutation.meta?.queued && !demoted) onError(error);
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Kept so that months seen before can be shown offline.
        gcTime: Infinity,
        retry: (count, error) => count < 2 && error instanceof ApiError && ['NETWORK', 'INTERNAL'].includes(error.code),
      },
      // By default TanStack pauses mutations while offline; these must run so they can be queued.
      mutations: { networkMode: 'always' },
    },
  });
}

interface SavedCache {
  owner: string | undefined;
  client: PersistedClient;
}

// Keeps the query cache in `store`, marked with the account it came from: another account's cache
// is never restored. Await `restored` before rendering.
export function persistCache(
  client: QueryClient,
  store: KeyValueStore,
  throttleMs = 1000,
  owner: () => string | undefined = () => undefined,
) {
  let latest: SavedCache | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // A tab left signed in as a previous or signed-out account must not write its cache back.
  const save = (saving: SavedCache) =>
    store.transact([SIGN_IN_KEY, OWNER_KEY], ([signIn, current]) =>
      current === saving.owner && isCurrent(signIn, saving.owner) ? [[CACHE, saving]] : [],
    );
  const persister = {
    persistClient(state: PersistedClient) {
      latest = { owner: owner(), client: state };
      timer ??= setTimeout(() => {
        timer = undefined;
        const saving = latest;
        if (saving) void save(saving).catch(() => {});
      }, throttleMs);
    },
    async restoreClient() {
      const saved = await store.get<SavedCache>(CACHE);
      if (!saved || saved.owner !== (await store.get<string>(OWNER_KEY))) return undefined;
      return isCurrent(await store.get(SIGN_IN_KEY), saved.owner) ? saved.client : undefined;
    },
    removeClient: () => store.delIf<SavedCache>(CACHE, (saved) => saved !== undefined && saved.owner === owner()),
  };
  const [, restored] = persistQueryClient({ queryClient: client, persister, maxAge: Infinity, buster: CACHE_VERSION });
  return {
    restored: restored.catch(() => {}),
    // Writes the cache now, for what must be on the device before the app goes on. Rejects if it
    // was not written.
    async save() {
      await restored.catch(() => {});
      const saving: SavedCache = {
        owner: owner(),
        client: { timestamp: Date.now(), buster: CACHE_VERSION, clientState: dehydrate(client) },
      };
      let written = false;
      await store.transact([SIGN_IN_KEY, OWNER_KEY], ([signIn, current]) => {
        written = current === saving.owner && isCurrent(signIn, saving.owner);
        return written ? [[CACHE, saving]] : [];
      });
      if (!written) throw new Error('The cache belongs to another account');
    },
    // Nothing of this account may be left: a write still waiting to happen is dropped first.
    async clear() {
      await restored.catch(() => {});
      client.clear();
      clearTimeout(timer);
      timer = undefined;
      latest = null;
      await persister.removeClient();
    },
  };
}

// Puts the server's answer to a queued write into the cached lists, then reloads what it affects.
export function onSentToCache(client: QueryClient) {
  return async (_op: QueuedOp, result: unknown) => {
    const row = result as Transaction;
    // A reload already under way may predate the write.
    await client.cancelQueries({ queryKey: ['transactions'] });
    if (row?.id && row.date) {
      for (const [key, rows] of client.getQueriesData<Transaction[]>({ queryKey: ['transactions'] })) {
        if (!rows) continue;
        const [, from, to] = key as [string, string, string];
        const others = rows.filter((t) => t.id !== row.id);
        const belongs = !row.deleted && row.date >= from && row.date <= to;
        // The list keeps the time it was loaded: one row is new, not the rest of it.
        const updatedAt = client.getQueryState(key)?.dataUpdatedAt;
        client.setQueryData(key, belongs ? [...others, row] : others, { updatedAt });
      }
    }
    void client.invalidateQueries({ queryKey: ['transactions'] });
    void client.invalidateQueries({ queryKey: ['balance'] });
  };
}
