import { dehydrate, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { dataFakes } from '../test/renderData';
import { DataContext } from './useData';
import { useBulkAddTransactions, useUndoImport } from './useImportActions';

// Without these the calendar would not show what was imported.
it.each([
  ['an import', useBulkAddTransactions, { payload: { batchId: 'batch-0001', filename: 'a.csv', rows: [] }, leftOut: 0 }],
  ['an undo', useUndoImport, { batchId: 'batch-0001' }],
])('reloads transactions, balances and history after %s', async (_, useAction, input) => {
  const fakes = dataFakes(() => ({}));
  const keys = [['transactions', '2026-03-01', '2026-03-31'], ['balance', '2026-03-01'], ['imports']];
  keys.forEach((key) => fakes.client.setQueryData(key, []));
  const { result } = renderHook(() => useAction() as { mutateAsync(input: unknown): Promise<unknown> }, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={fakes.client}>
        <DataContext.Provider value={{ api: fakes.api, queue: fakes.queue, ready: true }}>{children}</DataContext.Provider>
      </QueryClientProvider>
    ),
  });
  await result.current.mutateAsync(input);
  expect(keys.map((key) => fakes.client.getQueryState(key)?.isInvalidated)).toEqual([true, true, true]);
});

// What is dehydrated is written to the device, and so is there after the app was closed.
it('keeps an unconfirmed import with the cached data', async () => {
  const fakes = dataFakes(() => {
    throw new Error('lost');
  });
  const { result } = renderHook(() => useBulkAddTransactions(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={fakes.client}>
        <DataContext.Provider value={{ api: fakes.api, queue: fakes.queue, ready: true }}>{children}</DataContext.Provider>
      </QueryClientProvider>
    ),
  });
  const payload = { batchId: 'batch-0001', filename: 'a.csv', rows: [] };
  await expect(result.current.mutateAsync({ payload, leftOut: 0 })).rejects.toThrow('lost');
  expect(dehydrate(fakes.client).queries.map((q) => q.state.data)).toEqual([{ payload, leftOut: 0, error: { message: 'lost' } }]);
});
