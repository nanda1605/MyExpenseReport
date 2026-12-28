import { QueryClient } from '@tanstack/react-query';
import { memoryStore } from '../test/data';
import { persistCache } from './queryClient';

it('restores cached data after a reload, and clear() removes it for good', async () => {
  const store = memoryStore();
  const first = new QueryClient();
  const persisted = persistCache(first, store, 0);
  await persisted.restored;
  first.setQueryData(['categories'], ['food']);
  await vi.waitFor(async () => expect(await store.get('cache')).toBeDefined());

  const second = new QueryClient();
  await persistCache(second, store, 0).restored;
  expect(second.getQueryData(['categories'])).toEqual(['food']);

  first.setQueryData(['settings'], 'x');
  await persisted.clear();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const third = new QueryClient();
  await persistCache(third, store, 0).restored;
  expect(third.getQueryData(['categories'])).toBeUndefined();
  expect(third.getQueryData(['settings'])).toBeUndefined();
});

it("does not restore another account's cache", async () => {
  const store = memoryStore();
  await store.set('owner', 'a@example.com');
  const first = new QueryClient();
  const persisted = persistCache(first, store, 0, () => 'a@example.com');
  await persisted.restored;
  first.setQueryData(['categories'], ['food']);
  await vi.waitFor(async () => expect(await store.get('cache')).toBeDefined());

  // The app closed after B took over, before the cache was rewritten.
  await store.set('owner', 'b@example.com');
  const second = new QueryClient();
  await persistCache(second, store, 0, () => 'b@example.com').restored;
  expect(second.getQueryData(['categories'])).toBeUndefined();
});

it("neither removes nor overwrites another account's cache from a stale tab", async () => {
  const store = memoryStore();
  await store.set('owner', 'b@example.com');
  await store.set('cache', { owner: 'b@example.com', client: 'theirs' });
  const stale = new QueryClient();
  const persisted = persistCache(stale, store, 0, () => 'a@example.com');
  await persisted.restored;
  stale.setQueryData(['categories'], ['food']);
  await new Promise((resolve) => setTimeout(resolve, 20));
  await persisted.clear();
  expect(await store.get('cache')).toEqual({ owner: 'b@example.com', client: 'theirs' });
});

it.each([
  ['saving', 'owner'],
  ['removing', 'cache'],
])("keeps the new account's cache when it arrives while a stale tab is %s", async (action, key) => {
  const store = memoryStore();
  await store.set('owner', 'a@example.com');
  const client = new QueryClient();
  const persisted = persistCache(client, store, 0, () => 'a@example.com');
  await persisted.restored;
  client.setQueryData(['categories'], ['food']);
  await vi.waitFor(async () => expect(await store.get('cache')).toBeDefined());

  // The other account takes over just after the stale tab has next read `key`.
  const theirs = { owner: 'b@example.com', client: 'theirs' };
  let switching = true;
  const takeOver = async () => {
    if (!switching) return;
    switching = false;
    await store.set('owner', 'b@example.com');
    await store.set('cache', theirs);
  };
  const read = store.get;
  store.get = async <T>(k: string) => {
    const value = await read<T>(k);
    if (k === key) await takeOver();
    return value;
  };

  if (action === 'saving') {
    client.setQueryData(['settings'], 'x');
    await new Promise((resolve) => setTimeout(resolve, 20));
  } else await persisted.clear();
  // With no separate read to interrupt, the switch happens here.
  await takeOver();
  expect(await store.get('cache')).toEqual(theirs);
});

it('neither saves nor restores the cache of a signed-out account', async () => {
  const store = memoryStore();
  await store.set('owner', 'a@example.com');
  const persist = async (client: QueryClient) => {
    await persistCache(client, store, 0, () => 'a@example.com').restored;
    return client;
  };
  const first = await persist(new QueryClient());
  first.setQueryData(['categories'], ['food']);
  await vi.waitFor(async () => expect(await store.get('cache')).toBeDefined());

  await store.set('signIn', { email: '' });
  expect((await persist(new QueryClient())).getQueryData(['categories'])).toBeUndefined();
  await store.del('cache');
  first.setQueryData(['settings'], 'x');
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(await store.get('cache')).toBeUndefined();
});

// A request must not leave before what is needed to repeat it is on the device.
it('save() writes at once, without waiting for the timer', async () => {
  const store = memoryStore();
  const first = new QueryClient();
  const persisted = persistCache(first, store, 60_000);
  await persisted.restored;
  first.setQueryData(['pendingImport'], { id: 1 });
  await persisted.save();

  const second = new QueryClient();
  await persistCache(second, store, 60_000).restored;
  expect(second.getQueryData(['pendingImport'])).toEqual({ id: 1 });
});

it('save() fails rather than skip another account\'s cache', async () => {
  const store = memoryStore();
  await store.set('owner', 'b@example.com');
  const persisted = persistCache(new QueryClient(), store, 60_000, () => 'a@example.com');
  await expect(persisted.save()).rejects.toThrow();
});
