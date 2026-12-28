// Sending a statement to the server, and taking one back. Both need a connection.
import { skipToken, useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import type { ImportRow } from '../features/import/confirm';
import { useData } from './useData';

export interface BulkResult {
  batchId: string;
  added: number;
  skipped: number;
}

// The confirmed import until the user is done with it. It is kept with the cached data, so that
// after a lost reply the same batchId can be sent again, even once the screen or the app was left.
export interface PendingImport {
  payload: { batchId: string; filename: string; rows: ImportRow[] };
  leftOut: number; // rows not sent
  result?: BulkResult;
  error?: { message: string; code?: string };
}

const PENDING = ['pendingImport'];

// Also after a failure: a lost reply does not mean nothing was written.
function useReload() {
  const client = useQueryClient();
  // Not awaited, so the outcome is shown without waiting for the reloads.
  return () => {
    for (const key of ['transactions', 'balance', 'imports']) void client.invalidateQueries({ queryKey: [key] });
  };
}

export function useBulkAddTransactions() {
  const { api, saveCache } = useData();
  const client = useQueryClient();
  // Only the import that is still pending: signing out meanwhile must not bring it back.
  const record = (batchId: string, outcome: Pick<PendingImport, 'result' | 'error'>) =>
    client.setQueryData<PendingImport | null>(PENDING, (pending) =>
      pending?.payload.batchId === batchId ? { ...pending, ...outcome } : pending,
    );

  return useMutation({
    mutationKey: ['importStatement'],
    mutationFn: async ({ payload, retry }: PendingImport & { retry?: boolean }) => {
      // The batchId has to be on the device before the server can write anything under it, or
      // closing the app now would lose the only safe way to try again. A retry's already is.
      if (!retry) {
        try {
          await saveCache?.();
        } catch (cause) {
          throw new ApiError('NOT_SENT', 'The import could not be saved on this device', { cause });
        }
      }
      return api.call<BulkResult>('importStatement', payload);
    },
    onMutate: ({ payload, leftOut }) => void client.setQueryData<PendingImport>(PENDING, { payload, leftOut }),
    onSuccess: (result, { payload }) => void record(payload.batchId, { result }),
    onError: (error: Error & { code?: string }, { payload }) =>
      void record(payload.batchId, { error: { message: error.message, code: error.code } }),
    onSettled: useReload(),
  });
}

export function usePendingImport() {
  const client = useQueryClient();
  const { data } = useQuery<PendingImport | null>({ queryKey: PENDING, queryFn: skipToken });
  // Includes a request sent before the screen was left and opened again.
  const sending = useIsMutating({ mutationKey: ['importStatement'] }) > 0;
  const { mutate } = useBulkAddTransactions();
  return {
    pending: data ?? null,
    sending,
    send: (next: PendingImport) => mutate(next),
    retry: (same: PendingImport) => mutate({ ...same, retry: true }),
    clear: () => void client.setQueryData(PENDING, null),
  };
}

export function useUndoImport() {
  const { api } = useData();
  return useMutation({
    mutationKey: ['undoImport'],
    mutationFn: (input: { batchId: string }) => api.call<{ removed: number }>('undoImport', input),
    onSettled: useReload(),
  });
}
