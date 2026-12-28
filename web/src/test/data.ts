import type { KeyValueStore } from '../data/offlineQueue';
import type { Transaction } from '../domain/transaction';

export function memoryStore(): KeyValueStore {
  const values = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => structuredClone(values.get(key)) as T | undefined,
    set: async (key, value) => void values.set(key, structuredClone(value)),
    del: async (key) => void values.delete(key),
    update: async <T>(key: string, change: (value: T | undefined) => T) => {
      const next = change(structuredClone(values.get(key)) as T | undefined);
      values.set(key, structuredClone(next));
      return next;
    },
    delIf: async (key, matches) => {
      if (matches(structuredClone(values.get(key)) as never)) values.delete(key);
    },
    transact: async (keys, change) => {
      for (const [key, value] of change(keys.map((k) => structuredClone(values.get(k))))) {
        if (value === undefined) values.delete(key);
        else values.set(key, structuredClone(value));
      }
    },
  };
}

export const tx = (change: Partial<Transaction> = {}): Transaction => ({
  id: 'tx-00000001',
  date: '2026-03-05',
  type: 'expense',
  amountCents: 1250,
  category: 'food',
  note: 'Lidl',
  source: 'manual',
  createdBy: 'partner1@example.com',
  createdByName: 'Partner 1',
  updatedBy: 'partner1@example.com',
  hash: 'h',
  createdAt: '2026-03-05T10:00:00.000Z',
  updatedAt: '2026-03-05T10:00:00.000Z',
  deleted: false,
  ...change,
});
