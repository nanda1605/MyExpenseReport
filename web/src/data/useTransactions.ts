import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useAuth } from '../auth/useAuth';
import { txHash } from '../domain/hash';
import type { Transaction } from '../domain/transaction';
import { useData, useQueuedOps } from './useData';
import type { NewOp, QueuedOp, QueuedWrite, TransactionPatch } from './offlineQueue';

// Beyond this many months, one request for the whole range is cheaper.
const MAX_MONTHLY_REQUESTS = 36;

const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

function monthRange(yyyyMm: string) {
  const [year, month] = yyyyMm.split('-').map(Number);
  return { from: `${yyyyMm}-01`, to: `${yyyyMm}-${lastDay(year, month)}` };
}

// The months a range touches, or null if there are too many.
function monthsIn(from: string, to: string): string[] | null {
  const index = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
  const first = index(from);
  const count = index(to) - first + 1;
  if (count > MAX_MONTHLY_REQUESTS) return null;
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const month = first + i;
    return `${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}`;
  });
}

// The server's rows with the writes it has not seen yet. `known` supplies a row that an edit
// moved into this range from elsewhere.
function withQueued(
  rows: Transaction[] | undefined,
  ops: QueuedOp[],
  from: string,
  to: string,
  known: (id: string) => Transaction | undefined,
): Transaction[] | undefined {
  const pending = ops.filter((op) => op.status === 'pending');
  if (pending.length === 0) return rows;
  const byId = new Map((rows ?? []).map((t) => [t.id, t]));
  const deleted = new Set<string>();
  // Every op is applied before filtering by date, so a later edit works on the moved row and
  // not on the old one still cached for its earlier month.
  for (const op of pending) {
    const { id } = op.payload;
    if (op.action === 'deleteTransaction') {
      deleted.add(id);
      byId.delete(id);
    } else if (op.action === 'addTransaction') byId.set(id, op.payload);
    else if (!deleted.has(id)) {
      const current = byId.get(id) ?? known(id);
      if (current) byId.set(id, { ...current, ...op.payload.patch });
    }
  }
  const result = [...byId.values()].filter((t) => t.date >= from && t.date <= to);
  return rows === undefined && result.length === 0 ? undefined : result;
}

function useListQuery() {
  const { api, ready } = useData();
  return (from: string, to: string) => ({
    queryKey: ['transactions', from, to],
    queryFn: () => api.call<Transaction[]>('listTransactions', { from, to }),
    enabled: ready,
  });
}

function useOverlay(rows: Transaction[] | undefined, from: string, to: string) {
  const ops = useQueuedOps();
  const client = useQueryClient();
  return useMemo(() => {
    const known = (id: string) =>
      client
        .getQueriesData<Transaction[]>({ queryKey: ['transactions'] })
        .flatMap(([, cached]) => cached ?? [])
        .find((t) => t.id === id);
    return withQueued(rows, ops, from, to, known);
  }, [client, rows, ops, from, to]);
}

// Reads every row cached on this device, whichever screen loaded it, with the queued writes applied.
// Loads nothing.
export function useCachedTransactions() {
  const ops = useQueuedOps();
  const client = useQueryClient();
  return useCallback(() => {
    // Cached ranges can overlap. Oldest first, each list replaces all that is known of its dates, so
    // a row that a later load no longer has is gone.
    const byId = new Map<string, Transaction>();
    const lists = client
      .getQueryCache()
      .findAll({ queryKey: ['transactions'] })
      .sort((a, b) => a.state.dataUpdatedAt - b.state.dataUpdatedAt);
    for (const { queryKey, state } of lists) {
      const rows = state.data as Transaction[] | undefined;
      if (!rows) continue;
      const [, from, to] = queryKey as [string, string, string];
      for (const [id, row] of byId) if (row.date >= from && row.date <= to) byId.delete(id);
      for (const row of rows) byId.set(row.id, row);
    }
    return withQueued([...byId.values()], ops, '0000-00-00', '9999-99-99', () => undefined) ?? [];
  }, [client, ops]);
}

export function useMonthTransactions(yyyyMm: string) {
  const { from, to } = monthRange(yyyyMm);
  const query = useQuery(useListQuery()(from, to));
  const data = useOverlay(query.data, from, to);
  return { ...query, data };
}

// Nothing is requested while not `enabled`.
export function useRangeTransactions(from: string, to: string, enabled = true) {
  const listQuery = useListQuery();
  const months = monthsIn(from, to);
  const ranges = months
    ? months.map((month) => listQuery(monthRange(month).from, monthRange(month).to))
    : [listQuery(from, to)];
  const queries = ranges.map((query) => ({ ...query, enabled: query.enabled && enabled }));
  const result = useQueries({
    queries,
    combine: (results) => ({
      // Whatever is cached is shown, even while other months are still missing.
      rows: results.some((r) => r.data) || results.length === 0 ? results.flatMap((r) => r.data ?? []) : undefined,
      // Every part of the range is there. Without this a total of some months looks like the whole.
      complete: results.every((r) => r.data !== undefined),
      error: results.find((r) => r.error)?.error ?? null,
      isError: results.some((r) => r.isError),
      isPending: results.some((r) => r.isPending),
      isFetching: results.some((r) => r.isFetching),
      refetch: () => Promise.all(results.map((r) => r.refetch())),
    }),
  });
  const all = useOverlay(result.rows, from, to);
  const data = useMemo(() => all?.filter((t) => t.date >= from && t.date <= to), [all, from, to]);
  const { rows: _rows, ...state } = result;
  return { ...state, data };
}

export function useBalanceBefore(date: string) {
  const { api, ready } = useData();
  return useQuery({
    queryKey: ['balance', date],
    queryFn: async () => (await api.call<{ cents: number }>('getBalanceBefore', { date })).cents,
    enabled: ready,
  });
}

// The mutation resolves once the write is sent or safely queued; a list shows it at once.
function useWrite<Input, Result>(toWrite: (input: Input) => { write: QueuedWrite; result: Result }) {
  const { queue, ready } = useData();
  const client = useQueryClient();
  return useMutation({
    meta: { queued: true },
    mutationFn: async (input: Input) => {
      const { write, result } = toWrite(input);
      // A new entry exists nowhere else, and the form that typed it may be closed when the server
      // refuses it. So it stays in the sync list.
      const keepRefused = write.action === 'addTransaction';
      await queue.submit({ opId: crypto.randomUUID(), ...write } as NewOp, { send: ready, keepRefused });
      return result;
    },
    onSettled: () => void client.invalidateQueries({ queryKey: ['balance'] }),
  });
}

export type NewTransaction = Pick<Transaction, 'date' | 'type' | 'amountCents' | 'category' | 'note'> & {
  id?: string; // pass one to know it before the mutation resolves, for Undo
  account?: string;
};

export function useAddTransaction() {
  const { user } = useAuth();
  return useWrite((input: NewTransaction) => {
    const at = new Date().toISOString();
    // The server sets its own values for everything but what was typed and the id.
    const row: Transaction = {
      ...input,
      id: input.id ?? crypto.randomUUID(),
      source: 'manual',
      createdBy: user!.email,
      createdByName: user!.displayName,
      updatedBy: user!.email,
      hash: txHash(input.date, input.amountCents, input.note),
      createdAt: at,
      updatedAt: at,
      deleted: false,
    };
    return { write: { action: 'addTransaction', payload: row }, result: row };
  });
}

export function useUpdateTransaction() {
  return useWrite((input: { id: string; patch: TransactionPatch }) => ({
    write: { action: 'updateTransaction', payload: input },
    result: undefined,
  }));
}

export function useDeleteTransaction() {
  return useWrite((input: { id: string }) => ({
    write: { action: 'deleteTransaction', payload: input },
    result: undefined,
  }));
}
