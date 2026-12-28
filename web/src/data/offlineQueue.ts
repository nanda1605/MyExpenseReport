// Writes waiting to reach the server. Every transaction write is saved here before it is sent, so
// closing the app or losing the network cannot lose it. Resending is safe: the server ignores an
// add it already has.
import { createStore, del, get, promisifyRequest, set, update } from 'idb-keyval';
import { isCurrent, SIGN_IN_KEY } from '../auth/profileStore';
import { ApiError } from '../api/client';
import type { Transaction } from '../domain/transaction';

export interface KeyValueStore {
  get<T>(k: string): Promise<T | undefined>;
  set(k: string, v: unknown): Promise<void>;
  del(k: string): Promise<void>;
  // Reads and writes in one transaction, so another tab cannot write in between.
  update<T>(k: string, change: (value: T | undefined) => T): Promise<T>;
  // Checks and deletes in one transaction.
  delIf<T>(k: string, matches: (value: T | undefined) => boolean): Promise<void>;
  // Reads `keys` and writes the returned entries in one transaction. An undefined value deletes.
  transact(keys: string[], change: (values: unknown[]) => [string, unknown][]): Promise<void>;
}

export function idbStore(): KeyValueStore {
  const store = createStore('expense-data', 'kv');
  return {
    get: (k) => get(k, store),
    set: (k, v) => set(k, v, store),
    del: (k) => del(k, store),
    async update<T>(k: string, change: (value: T | undefined) => T) {
      let next!: T;
      await update<T>(k, (value) => (next = change(value)), store);
      return next;
    },
    delIf: (k, matches) =>
      store('readwrite', (s) => {
        const read = s.get(k);
        read.onsuccess = () => {
          if (matches(read.result)) s.delete(k);
        };
        return promisifyRequest(s.transaction);
      }),
    transact: (keys, change) =>
      store('readwrite', (s) => {
        const reads = keys.map((k) => s.get(k));
        // Requests finish in order, so every value is in by the last one.
        reads[reads.length - 1].onsuccess = () => {
          for (const [k, v] of change(reads.map((read) => read.result))) {
            if (v === undefined) s.delete(k);
            else s.put(v, k);
          }
        };
        return promisifyRequest(s.transaction);
      }),
  };
}

export type TransactionPatch = Partial<
  Pick<Transaction, 'date' | 'type' | 'amountCents' | 'category' | 'note' | 'account'>
>;

export type QueuedWrite =
  | { action: 'addTransaction'; payload: Transaction }
  | { action: 'updateTransaction'; payload: { id: string; patch: TransactionPatch } }
  | { action: 'deleteTransaction'; payload: { id: string } };

export type NewOp = { opId: string } & QueuedWrite;

export type QueuedOp = NewOp & {
  attempts: number;
  status: 'pending' | 'dead' | 'stuck';
  nextAttemptAt: number; // epoch ms
  owner?: string; // the account that queued it
  lastError?: string;
};

export const MAX_ATTEMPTS = 8;
const MAX_BACKOFF_MS = 5 * 60_000;
const OPS = 'queue';
export const OWNER_KEY = 'owner';
const LOCK = 'expense-queue';
const PERMANENT = ['VALIDATION', 'NOT_FOUND', 'UNKNOWN_ACTION'];

const idOf = (op: NewOp) => op.payload.id;
// Ops depend on each other only within one account. An op without an owner belongs to whoever is here.
const related = (a: NewOp & { owner?: string }, b: NewOp & { owner?: string }) =>
  idOf(a) === idOf(b) && (a.owner === undefined || b.owner === undefined || a.owner === b.owner);

export interface QueueOptions {
  onAuthError?: (code: 'UNAUTHENTICATED' | 'FORBIDDEN') => void;
  // Called with the server's answer before the op leaves the queue.
  onSent?: (op: QueuedOp, result: unknown) => void | Promise<void>;
  now?: () => number;
}

export function createOfflineQueue(
  store: KeyValueStore,
  api: { call: <T>(action: string, payload?: unknown) => Promise<T> },
  opts: QueueOptions = {},
) {
  const now = opts.now ?? Date.now;
  let ops: QueuedOp[] = [];
  const listeners = new Set<() => void>();
  // Ops someone is waiting on: a permanent failure is reported to them, and the op is dropped
  // instead of dead-lettered unless they asked to keep it.
  const waiters = new Map<string, { keep: boolean; error?: unknown }>();
  // Bumped by clear(), so an answer that arrives afterwards is ignored.
  let epoch = 0;
  let running: Promise<{ sent: number; failed: number }> | null = null;
  let again = false;

  // The account this tab is signed in as. Another tab may since have switched to a different one.
  let owner: string | undefined;
  const mine = (op: QueuedOp) => op.owner === undefined || op.owner === owner;

  // Only this account's ops are ever held, shown or counted.
  const publish = (stored: QueuedOp[]) => {
    ops = stored.filter(mine);
    listeners.forEach((listener) => listener());
  };

  // Changes run one at a time, starting after the stored ops are loaded.
  let chain: Promise<unknown> = Promise.all([store.get<QueuedOp[]>(OPS), store.get<string>(OWNER_KEY)]).then(
    ([saved, savedOwner]) => {
      owner = savedOwner;
      publish(saved ?? []);
    },
  );
  function serial<T>(work: () => Promise<T>): Promise<T> {
    const result = chain.then(work);
    chain = result.catch(() => {});
    return result;
  }
  // Applied to what is stored, not to this tab's copy, so tabs cannot overwrite each other.
  const mutate = (change: (current: QueuedOp[]) => QueuedOp[]) =>
    serial(async () => publish(await store.update<QueuedOp[]>(OPS, (stored) => change(stored ?? []))));
  const reload = () => serial(async () => publish((await store.get<QueuedOp[]>(OPS)) ?? []));

  const patchOp = (opId: string, change: Partial<QueuedOp>) =>
    mutate((list) => list.map((op) => (op.opId === opId ? ({ ...op, ...change } as QueuedOp) : op)));

  // Later ops for the same entry cannot go ahead of one that failed, so they fail with it.
  const failFrom = (opId: string, status: 'dead' | 'stuck', change: Partial<QueuedOp>, remove = false) =>
    mutate((list) => {
      const at = list.findIndex((op) => op.opId === opId);
      if (at < 0) return list;
      return list.flatMap((op, i): QueuedOp[] => {
        if (i === at) return remove ? [] : [{ ...op, ...change, status } as QueuedOp];
        return i > at && related(op, list[at]) && op.status === 'pending' ? [{ ...op, status } as QueuedOp] : [op];
      });
    });

  async function nextDue(): Promise<QueuedOp | undefined> {
    await reload();
    // This tab's sign-in is out of date: signed out, or the queue now belongs to someone else.
    if ((await store.get<string>(OWNER_KEY)) !== owner) return undefined;
    if (!isCurrent(await store.get(SIGN_IN_KEY), owner)) return undefined;
    const blocked = new Set<string>();
    const time = now();
    return ops.find((op) => {
      if (blocked.has(idOf(op))) return false;
      if (op.status === 'pending' && op.nextAttemptAt <= time) return true;
      blocked.add(idOf(op));
      return false;
    });
  }

  // Sends what is due, in order. Returns early when nothing more can be sent for now.
  async function run(total: { sent: number; failed: number }) {
    const started = epoch;
    for (let op = await nextDue(); op && epoch === started; op = await nextDue()) {
      let result: unknown;
      try {
        result = await api.call(op.action, op.payload);
      } catch (err) {
        if (epoch !== started) return;
        const code = err instanceof ApiError ? err.code : 'INTERNAL';
        const lastError = err instanceof Error ? err.message : String(err);
        const waiter = waiters.get(op.opId);

        if (code === 'NETWORK') return;
        if (code === 'UNAUTHENTICATED' || code === 'FORBIDDEN') {
          if (code === 'FORBIDDEN' && waiter) {
            waiter.error = err;
            await failFrom(op.opId, 'dead', { lastError }, !waiter.keep);
          }
          opts.onAuthError?.(code);
          return;
        }
        total.failed += 1;
        if (PERMANENT.includes(code)) {
          if (waiter) waiter.error = err;
          await failFrom(op.opId, 'dead', { lastError }, waiter && !waiter.keep);
        } else {
          const attempts = op.attempts + 1;
          const nextAttemptAt = now() + Math.min(2 ** attempts * 1000, MAX_BACKOFF_MS);
          if (attempts >= MAX_ATTEMPTS) await failFrom(op.opId, 'stuck', { attempts, nextAttemptAt, lastError });
          else await patchOp(op.opId, { attempts, nextAttemptAt, lastError });
        }
        continue;
      }
      if (epoch !== started) return;
      try {
        await opts.onSent?.(op, result);
      } catch (err) {
        // The server has the write. A screen that could not be updated reloads it later.
        console.error(err);
      }
      const { opId } = op;
      total.sent += 1;
      await mutate((list) => list.filter((o) => o.opId !== opId));
    }
  }

  // One flush at a time, so two triggers cannot send the same op.
  function flush() {
    again = true;
    running ??= (async () => {
      const total = { sent: 0, failed: 0 };
      try {
        while (again) {
          again = false;
          // One tab sends at a time, so an older request cannot overtake a newer one.
          if (navigator.locks) await navigator.locks.request(LOCK, () => run(total));
          else await run(total);
        }
      } finally {
        running = null;
      }
      return total;
    })();
    return running;
  }

  const enqueue = (op: NewOp) =>
    mutate((list) => {
      const failed = list.find((o) => related(o, { ...op, owner }) && o.status !== 'pending');
      return [...list, { ...op, owner, attempts: 0, status: failed?.status ?? 'pending', nextAttemptAt: 0 }];
    });

  // Removes this account's ops. A tab left signed in as a previous account leaves the others.
  const clear = () => {
    epoch += 1;
    return mutate((list) => list.filter((op) => !mine(op)));
  };

  return {
    enqueue,
    flush,
    clear,

    // Saves the op and, if `send`, tries it at once. Resolves when it is sent or safely queued;
    // rejects when the server refuses it for good. The refused op is dropped, or with `keepRefused`
    // dead-lettered, for a caller that may be gone by then.
    async submit(op: NewOp, { send, keepRefused = false }: { send: boolean; keepRefused?: boolean }) {
      const waiter: { keep: boolean; error?: unknown } = { keep: keepRefused };
      waiters.set(op.opId, waiter);
      try {
        await enqueue(op);
        if (send) await flush();
      } finally {
        waiters.delete(op.opId);
      }
      if (waiter.error) throw waiter.error;
    },

    // The ops as of the last change, for rendering.
    snapshot: () => ops,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    // These read the store again: another tab may have added to it.
    async list() {
      await reload();
      return ops;
    },
    async pendingCount() {
      await reload();
      return ops.length;
    },
    async listDeadLetters() {
      await reload();
      return ops.filter((op) => op.status !== 'pending');
    },

    // Also brings back the ops that failed along with this one.
    retry: (opId: string) =>
      mutate((list) => {
        const target = list.find((op) => op.opId === opId);
        if (!target) return list;
        return list.map((op) =>
          related(op, target) && op.status !== 'pending'
            ? ({ ...op, status: 'pending', attempts: 0, nextAttemptAt: 0 } as QueuedOp)
            : op,
        );
      }),

    // Without its add, the later ops for an entry have nothing to act on.
    discard: (opId: string) =>
      mutate((list) => {
        const target = list.find((op) => op.opId === opId);
        if (!target) return list;
        return list.filter((op) =>
          target.action === 'addTransaction' ? !related(op, target) : op.opId !== opId,
        );
      }),

    owner: () => owner,

    // The local data belongs to one account. If it was another's, clearData runs, then the other
    // account's ops are dropped as the new owner is recorded, so an interrupted switch is redone.
    // A sign-in that has since been superseded changes nothing that is stored for the newer one.
    async claim(email: string, clearData: () => unknown = () => {}) {
      const claimant = email.toLowerCase();
      const current = (signIn: unknown) => isCurrent(signIn, claimant);
      await chain;
      let changed = false;
      if (current(await store.get(SIGN_IN_KEY))) {
        const previous = await store.get<string>(OWNER_KEY);
        if (previous !== undefined && previous !== claimant) {
          epoch += 1;
          await clearData();
        }
        // Checked again here: another tab may have signed in during the awaits above.
        await serial(() =>
          store.transact([SIGN_IN_KEY, OWNER_KEY, OPS], ([signIn, owned, stored]) => {
            if (!current(signIn)) return [];
            changed = owned !== undefined && owned !== claimant;
            const kept = ((stored ?? []) as QueuedOp[]).filter((op) => op.owner === claimant);
            return changed ? [[OWNER_KEY, claimant], [OPS, kept]] : [[OWNER_KEY, claimant]];
          }),
        );
      }
      // Superseded or not, this tab now sees only its own account's ops.
      owner = claimant;
      // What is in memory may be the newer account's.
      if (!current(await store.get(SIGN_IN_KEY))) await clearData();
      await reload();
      return changed;
    },
  };
}

export type OfflineQueue = ReturnType<typeof createOfflineQueue>;
