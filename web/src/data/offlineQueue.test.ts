import { ApiError } from '../api/client';
import { createProfileStore } from '../auth/profileStore';
import { memoryStore, tx } from '../test/data';
import { createOfflineQueue, idbStore, MAX_ATTEMPTS } from './offlineQueue';

const add = (id: string, opId = `add-${id}`) => ({ opId, action: 'addTransaction' as const, payload: tx({ id }) });
const del = (id: string, opId = `del-${id}`) => ({ opId, action: 'deleteTransaction' as const, payload: { id } });
const fail = (code: string) => () => Promise.reject(new ApiError(code, `${code} message`));

function setup(options: Parameters<typeof createOfflineQueue>[2] = {}) {
  const store = memoryStore();
  const call = vi.fn(async (_action: string, payload?: unknown): Promise<unknown> => payload);
  const clock = { now: 1000 };
  const queue = createOfflineQueue(store, { call: call as never }, { now: () => clock.now, ...options });
  const sentIds = () => call.mock.calls.map(([action, payload]) => `${action}:${(payload as { id: string }).id}`);
  const statuses = async () => Object.fromEntries((await queue.list()).map((op) => [op.opId, op.status]));
  return { store, call, queue, clock, sentIds, statuses };
}

it('keeps ops across a reload', async () => {
  const { store, queue } = setup();
  await queue.enqueue(add('a'));
  const reloaded = createOfflineQueue(store, { call: vi.fn() });
  expect(await reloaded.pendingCount()).toBe(1);
});

it('keeps ops in IndexedDB', async () => {
  const store = idbStore();
  const queue = createOfflineQueue(store, { call: vi.fn() });
  await queue.enqueue(add('a'));
  expect(await createOfflineQueue(idbStore(), { call: vi.fn() }).pendingCount()).toBe(1);
  await queue.clear();
});

it('sends in FIFO order and removes what was sent', async () => {
  const { queue, sentIds } = setup();
  await queue.enqueue(add('a'));
  await queue.enqueue(add('b'));
  await queue.enqueue(del('a'));
  expect(await queue.flush()).toEqual({ sent: 3, failed: 0 });
  expect(sentIds()).toEqual(['addTransaction:a', 'addTransaction:b', 'deleteTransaction:a']);
  expect(await queue.pendingCount()).toBe(0);
});

it('does not double-send when flushed twice at once', async () => {
  const { queue, call } = setup();
  await queue.enqueue(add('a'));
  await Promise.all([queue.flush(), queue.flush()]);
  expect(call).toHaveBeenCalledTimes(1);
});

it('stops on NETWORK and keeps every op', async () => {
  const { queue, call } = setup();
  call.mockImplementation(fail('NETWORK'));
  await queue.enqueue(add('a'));
  await queue.enqueue(add('b'));
  await queue.flush();
  expect(call).toHaveBeenCalledTimes(1);
  expect(await queue.pendingCount()).toBe(2);
});

it.each(['UNAUTHENTICATED', 'FORBIDDEN'])('pauses on %s without dead-lettering', async (code) => {
  const onAuthError = vi.fn();
  const { queue, call, statuses } = setup({ onAuthError });
  call.mockImplementation(fail(code));
  await queue.enqueue(add('a'));
  await queue.enqueue(add('b'));
  await queue.flush();
  expect(onAuthError).toHaveBeenCalledWith(code);
  expect(call).toHaveBeenCalledTimes(1);
  expect(await statuses()).toEqual({ 'add-a': 'pending', 'add-b': 'pending' });
});

it.each(['VALIDATION', 'NOT_FOUND', 'UNKNOWN_ACTION'])('dead-letters %s and does not retry it', async (code) => {
  const { queue, call } = setup();
  call.mockImplementationOnce(fail(code));
  await queue.enqueue(add('a'));
  await queue.flush();
  await queue.flush();
  expect(call).toHaveBeenCalledTimes(1);
  expect(await queue.listDeadLetters()).toMatchObject([{ opId: 'add-a', status: 'dead', lastError: `${code} message` }]);
});

it('moves later ops for the same id with a dead one, and sends the others', async () => {
  const { queue, call, statuses, sentIds } = setup();
  call.mockImplementationOnce(fail('VALIDATION'));
  await queue.enqueue(add('a'));
  await queue.enqueue(del('a'));
  await queue.enqueue(add('b'));
  await queue.flush();
  expect(await statuses()).toEqual({ 'add-a': 'dead', 'del-a': 'dead' });
  expect(sentIds()).toEqual(['addTransaction:a', 'addTransaction:b']);
  await queue.enqueue(del('a', 'later'));
  expect((await statuses()).later).toBe('dead');
});

it('backs off on INTERNAL: other ids go on, the same id waits', async () => {
  const { queue, call, clock, sentIds } = setup();
  call.mockImplementationOnce(fail('INTERNAL'));
  await queue.enqueue(add('a'));
  await queue.enqueue(del('a'));
  await queue.enqueue(add('b'));
  await queue.flush();
  expect(sentIds()).toEqual(['addTransaction:a', 'addTransaction:b']);
  expect((await queue.list())[0]).toMatchObject({ attempts: 1, nextAttemptAt: clock.now + 2000 });
  clock.now += 2000;
  await queue.flush();
  expect(sentIds().slice(2)).toEqual(['addTransaction:a', 'deleteTransaction:a']);
});

it('caps the backoff at 5 minutes and gives up as stuck after MAX_ATTEMPTS', async () => {
  const { queue, call, clock, statuses } = setup();
  call.mockImplementation(fail('INTERNAL'));
  await queue.enqueue(add('a'));
  await queue.enqueue(del('a'));
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    await queue.flush();
    const [op] = await queue.list();
    expect(op.nextAttemptAt - clock.now).toBeLessThanOrEqual(300_000);
    clock.now += 300_000;
  }
  expect(await statuses()).toEqual({ 'add-a': 'stuck', 'del-a': 'stuck' });
});

it('retry brings back the op and the ones moved with it; discarding an add drops them', async () => {
  const { queue, call, statuses } = setup();
  call.mockImplementation(fail('VALIDATION'));
  await queue.enqueue(add('a'));
  await queue.enqueue(del('a'));
  await queue.flush();
  await queue.retry('add-a');
  expect(await statuses()).toEqual({ 'add-a': 'pending', 'del-a': 'pending' });
  await queue.flush();
  await queue.discard('add-a');
  expect(await queue.pendingCount()).toBe(0);
});

describe('submit', () => {
  it('saves before sending, so closing the app mid-send loses nothing', async () => {
    const { store, queue, call } = setup();
    call.mockImplementation(() => new Promise(() => {}));
    void queue.submit(add('a'), { send: true });
    await vi.waitFor(() => expect(call).toHaveBeenCalled());
    expect(await createOfflineQueue(store, { call: vi.fn() }).pendingCount()).toBe(1);
  });

  it.each(['NETWORK', 'INTERNAL', 'UNAUTHENTICATED'])('keeps the op on %s', async (code) => {
    const { queue, call } = setup();
    call.mockImplementation(fail(code));
    await expect(queue.submit(add('a'), { send: true })).resolves.toBeUndefined();
    expect(await queue.pendingCount()).toBe(1);
  });

  it.each(['VALIDATION', 'NOT_FOUND', 'UNKNOWN_ACTION', 'FORBIDDEN'])('rejects and removes the op on %s', async (code) => {
    const onAuthError = vi.fn();
    const { queue, call } = setup({ onAuthError });
    call.mockImplementation(fail(code));
    await expect(queue.submit(add('a'), { send: true })).rejects.toMatchObject({ code });
    expect(await queue.pendingCount()).toBe(0);
    expect(onAuthError).toHaveBeenCalledTimes(code === 'FORBIDDEN' ? 1 : 0);
  });

  it('only saves when told not to send', async () => {
    const { queue, call } = setup();
    await queue.submit(add('a'), { send: false });
    expect(call).not.toHaveBeenCalled();
    expect(await queue.pendingCount()).toBe(1);
  });
});

it('ignores the answer to a send that was still going at clear()', async () => {
  const onSent = vi.fn();
  const { queue, call } = setup({ onSent });
  let answer!: (value: unknown) => void;
  call.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const submitted = queue.submit(add('a'), { send: true });
  await vi.waitFor(() => expect(call).toHaveBeenCalled());
  await queue.clear();
  answer({});
  await submitted;
  expect(onSent).not.toHaveBeenCalled();
  expect(await queue.pendingCount()).toBe(0);
});

it("drops another account's ops when a new one claims the queue", async () => {
  const { queue } = setup();
  expect(await queue.claim('a@example.com')).toBe(false);
  await queue.enqueue(add('a'));
  expect(await queue.claim('A@example.com')).toBe(false);
  expect(await queue.pendingCount()).toBe(1);
  expect(await queue.claim('b@example.com')).toBe(true);
  expect(await queue.pendingCount()).toBe(0);
});


describe('two tabs on one store', () => {
  const tab = (store: ReturnType<typeof memoryStore>) => {
    const call = vi.fn(async (_action: string, payload?: unknown): Promise<unknown> => payload);
    return { call, queue: createOfflineQueue(store, { call: call as never }) };
  };

  it.each([['memory', memoryStore], ['IndexedDB', idbStore]])('do not overwrite each other in %s', async (_name, make) => {
    const store = make();
    const first = tab(store).queue;
    const second = tab(store).queue;
    await first.clear();
    await second.list(); // both have loaded before either writes
    await first.enqueue(add('a'));
    await second.enqueue(add('b'));
    expect(await tab(store).queue.pendingCount()).toBe(2);
    expect(await first.pendingCount()).toBe(2);
    await first.clear();
  });

  it('never send what a tab of the previous account queued', async () => {
    const store = memoryStore();
    const stale = tab(store);
    await stale.queue.claim('a@example.com');
    const current = tab(store);
    await current.queue.claim('b@example.com');
    await stale.queue.enqueue(add('a'));
    await stale.queue.flush();
    await current.queue.flush();
    expect(stale.call).not.toHaveBeenCalled();
    expect(current.call).not.toHaveBeenCalled();
    expect(await current.queue.pendingCount()).toBe(0);
  });
});

it('records the new owner only after the previous account\'s data is cleared', async () => {
  const { store, queue } = setup();
  await queue.claim('a@example.com');
  let ownerWhileClearing: unknown;
  await queue.claim('b@example.com', async () => {
    ownerWhileClearing = await store.get('owner');
  });
  expect(ownerWhileClearing).toBe('a@example.com');
  expect(await store.get('owner')).toBe('b@example.com');
});

describe('a tab left signed in as the previous account', () => {
  async function switched() {
    const store = memoryStore();
    const call = vi.fn(async () => ({}));
    const stale = createOfflineQueue(store, { call: call as never });
    await stale.claim('a@example.com');
    const current = createOfflineQueue(store, { call: call as never });
    await current.claim('b@example.com');
    await current.enqueue(add('b'));
    return { stale, current };
  }

  it("neither counts nor clears the new account's writes", async () => {
    const { stale, current } = await switched();
    expect(await stale.pendingCount()).toBe(0);
    await stale.clear();
    expect(await current.pendingCount()).toBe(1);
  });

  it("never shows the new account's writes", async () => {
    const { stale } = await switched();
    const seen: unknown[] = [];
    stale.subscribe(() => seen.push(...stale.snapshot()));
    await stale.flush();
    expect(await stale.list()).toEqual([]);
    expect(await stale.listDeadLetters()).toEqual([]);
    expect(seen).toEqual([]);
  });
});

it("keeps a write the new account queued while a stale tab's flush was running", async () => {
  const store = memoryStore();
  const stale = createOfflineQueue(store, { call: vi.fn() });
  await stale.claim('a@example.com');
  const current = createOfflineQueue(store, { call: vi.fn() });

  // The other account takes over just after the stale tab has passed its owner check.
  const read = store.get;
  let switching = true;
  store.get = async <T>(key: string) => {
    const value = await read<T>(key);
    if (switching && key === 'owner') {
      switching = false;
      await current.claim('b@example.com');
      await current.enqueue(add('b'));
    }
    return value;
  };

  await stale.flush();
  expect(await current.pendingCount()).toBe(1);
});

it.each([['memory', memoryStore], ['IndexedDB', idbStore]])('writes and deletes only on a match in %s', async (_name, make) => {
  const store = make();
  await store.set('guard', 'mine');
  await store.transact(['guard'], ([guard]) => (guard === 'theirs' ? [['value', 1]] : []));
  expect(await store.get('value')).toBeUndefined();
  await store.transact(['guard'], ([guard]) => (guard === 'mine' ? [['value', 1]] : []));
  expect(await store.get('value')).toBe(1);
  await store.delIf('value', (value) => value === 2);
  expect(await store.get('value')).toBe(1);
  await store.delIf('value', (value) => value === 1);
  expect(await store.get('value')).toBeUndefined();
  await store.del('guard');
});

describe("another account's failed entry for the same transaction", () => {
  const theirs = { ...add('a', 'theirs'), owner: 'a@example.com', status: 'dead', attempts: 1, nextAttemptAt: 0 };

  async function withTheirs() {
    const fakes = setup();
    await fakes.queue.claim('b@example.com');
    await fakes.store.set('queue', [theirs]);
    const stored = async () => (await fakes.store.get<{ opId: string }[]>('queue'))!;
    return { ...fakes, stored };
  }

  it('does not fail a new edit', async () => {
    const { queue, call, stored } = await withTheirs();
    await queue.enqueue(del('a'));
    expect(await queue.flush()).toEqual({ sent: 1, failed: 0 });
    expect(call).toHaveBeenCalledTimes(1);
    expect(await stored()).toEqual([theirs]);
  });

  it.each(['retry', 'discard'] as const)('is left alone by %s', async (action) => {
    const { queue, call, stored } = await withTheirs();
    call.mockImplementation(fail('VALIDATION'));
    await queue.enqueue(add('a', 'ours'));
    await queue.flush();
    await queue[action]('ours');
    expect((await stored())[0]).toEqual(theirs);
  });

  it('keeps its status when ours fails', async () => {
    const { queue, call, store, stored } = await withTheirs();
    const waiting = { ...theirs, status: 'pending' };
    call.mockImplementation(fail('VALIDATION'));
    await store.set('queue', []);
    await queue.enqueue(add('a', 'ours'));
    await store.set('queue', [...(await stored()), waiting]);
    await queue.flush();
    expect((await stored()).at(-1)).toEqual(waiting);
  });
});

describe.each([['memory', memoryStore], ['IndexedDB', idbStore]])('a delayed claim in %s', (_name, make) => {
  // A has saved its profile; B signs in, claims and writes before A claims.
  async function takenOver() {
    const store = make();
    await store.del('owner');
    await store.del('queue');
    const profiles = createProfileStore(store);
    const call = vi.fn(async () => ({}));
    const stale = createOfflineQueue(store, { call: call as never });
    const current = createOfflineQueue(store, { call: call as never });
    await profiles.begin('a@example.com');
    const takeOver = async () => {
      await profiles.begin('b@example.com');
      await current.claim('b@example.com');
      await current.enqueue(add('b'));
    };
    const expectUntouched = async () => {
      expect(await store.get('owner')).toBe('b@example.com');
      expect(await current.pendingCount()).toBe(1);
      expect(await stale.list()).toEqual([]);
      await stale.flush();
      expect(call).not.toHaveBeenCalled();
    };
    return { store, stale, takeOver, expectUntouched };
  }

  it('leaves the newer account its queue', async () => {
    const { stale, takeOver, expectUntouched } = await takenOver();
    await takeOver();
    const clearData = vi.fn();
    expect(await stale.claim('a@example.com', clearData)).toBe(false);
    expect(clearData).toHaveBeenCalled();
    await expectUntouched();
  });

  it('does so when the sign-in arrives after its first check', async () => {
    const { store, stale, takeOver, expectUntouched } = await takenOver();
    const read = store.get;
    let switching = true;
    store.get = async <T>(key: string) => {
      const value = await read<T>(key);
      if (switching && key === 'owner') {
        switching = false;
        await takeOver();
      }
      return value;
    };
    expect(await stale.claim('a@example.com')).toBe(false);
    await expectUntouched();
  });
});

it.each([['memory', memoryStore], ['IndexedDB', idbStore]])('sends nothing after a sign-out in another tab, in %s', async (_name, make) => {
  const store = make();
  for (const key of ['owner', 'queue', 'signIn']) await store.del(key);
  const profiles = createProfileStore(store);
  const call = vi.fn(async () => ({}));
  const other = createOfflineQueue(store, { call: call as never });
  await profiles.begin('a@example.com');
  await other.claim('a@example.com');

  await profiles.delIf(() => true); // what signing out does
  await other.enqueue(add('a'));
  await other.flush();
  expect(call).not.toHaveBeenCalled();

  // Signing in again sends it.
  await profiles.begin('a@example.com');
  await other.flush();
  expect(call).toHaveBeenCalledTimes(1);
});
