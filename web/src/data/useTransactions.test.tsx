import { act, screen, waitFor } from '@testing-library/react';
import { ApiError } from '../api/client';
import { tx } from '../test/data';
import { dataFakes, renderData } from '../test/renderData';
import { useSaveSettings } from './useReferenceData';
import {
  useAddTransaction,
  useBalanceBefore,
  useDeleteTransaction,
  useMonthTransactions,
  useRangeTransactions,
  useUpdateTransaction,
} from './useTransactions';

const hooks = {} as {
  add: ReturnType<typeof useAddTransaction>;
  update: ReturnType<typeof useUpdateTransaction>;
  remove: ReturnType<typeof useDeleteTransaction>;
  settings: ReturnType<typeof useSaveSettings>;
};

function Probe() {
  const march = useMonthTransactions('2026-03');
  const balance = useBalanceBefore('2026-03-01');
  Object.assign(hooks, {
    add: useAddTransaction(),
    update: useUpdateTransaction(),
    remove: useDeleteTransaction(),
    settings: useSaveSettings(),
  });
  return (
    <>
      <p data-testid="notes">{march.data?.map((t) => `${t.note}:${t.amountCents}`).join(',')}</p>
      <p data-testid="balance">{balance.data}</p>
    </>
  );
}

const input = { date: '2026-03-07', type: 'expense' as const, amountCents: 500, category: 'food', note: 'Bread' };
const notes = () => screen.getByTestId('notes').textContent;

// A server holding one row; `down` makes writes fail with that code.
function server() {
  const state = { rows: [tx()], down: '', balance: 100 };
  const fakes = dataFakes((action, payload: never) => {
    if (action === 'listTransactions') return state.rows.filter((r) => !r.deleted);
    if (action === 'getBalanceBefore') return { cents: state.balance };
    if (state.down) throw new ApiError(state.down, `${state.down} message`);
    const body = payload as { id: string; patch?: object };
    if (action === 'addTransaction') state.rows.push(body as never);
    if (action === 'updateTransaction') state.rows = state.rows.map((r) => (r.id === body.id ? { ...r, ...body.patch } : r));
    if (action === 'deleteTransaction') state.rows = state.rows.map((r) => (r.id === body.id ? { ...r, deleted: true } : r));
    return state.rows.find((r) => r.id === body.id) ?? {};
  });
  return { state, fakes };
}

async function loaded(auth = {}) {
  const { state, fakes } = server();
  const view = renderData(<Probe />, fakes, auth);
  await waitFor(() => expect(notes()).toBe('Lidl:1250'));
  return { state, ...view };
}

it('asks for the whole month and unwraps the balance', async () => {
  const { call } = await loaded();
  expect(call).toHaveBeenCalledWith('listTransactions', { from: '2026-03-01', to: '2026-03-31' });
  await waitFor(() => expect(screen.getByTestId('balance')).toHaveTextContent('100'));
});

it('shows an added entry at once, with the signed-in user', async () => {
  const { call } = await loaded();
  call.mockImplementationOnce(() => new Promise(() => {}));
  act(() => hooks.add.mutate(input));
  await waitFor(() => expect(notes()).toBe('Lidl:1250,Bread:500'));
  expect(call).toHaveBeenCalledWith(
    'addTransaction',
    expect.objectContaining({ ...input, createdByName: 'Partner 1', source: 'manual', id: expect.any(String) }),
  );
});

it('keeps the entry when the network is down, also after a refetch', async () => {
  const { state, client, queue } = await loaded();
  state.down = 'NETWORK';
  await act(() => hooks.add.mutateAsync(input));
  await act(() => client.refetchQueries());
  expect(notes()).toBe('Lidl:1250,Bread:500');
  expect(await queue.pendingCount()).toBe(1);
});

it('does not send while signed out, and sends once ready', async () => {
  const { call, queue, setAuth } = await loaded();
  setAuth({ status: 'offline', token: null });
  await act(() => hooks.add.mutateAsync(input));
  expect(call.mock.calls.filter(([action]) => action === 'addTransaction')).toHaveLength(0);
  setAuth({ status: 'ready' });
  await waitFor(async () => expect(await queue.pendingCount()).toBe(0));
  expect(notes()).toBe('Lidl:1250,Bread:500');
}, 10000);

it.each(['VALIDATION', 'NOT_FOUND', 'UNKNOWN_ACTION', 'FORBIDDEN'])('rolls back on %s', async (code) => {
  const { state, onAuthError } = await loaded();
  state.down = code;
  await act(async () => {
    await expect(hooks.add.mutateAsync(input)).rejects.toMatchObject({ code });
  });
  expect(notes()).toBe('Lidl:1250');
  expect(onAuthError).toHaveBeenCalledTimes(code === 'FORBIDDEN' ? 1 : 0);
});

it.each(['VALIDATION', 'FORBIDDEN'])('keeps an entry refused with %s, to be sent again', async (code) => {
  const { state, queue } = await loaded();
  state.down = code;
  await act(async () => {
    await expect(hooks.add.mutateAsync(input)).rejects.toMatchObject({ code });
  });
  const [failed] = await queue.listDeadLetters();
  expect(failed).toMatchObject({ status: 'dead', lastError: `${code} message`, payload: input });

  // Access is restored, or the cause is otherwise put right.
  state.down = '';
  await act(async () => {
    await queue.retry(failed.opId);
    await queue.flush();
  });
  expect(await queue.pendingCount()).toBe(0);
  expect(state.rows).toContainEqual(expect.objectContaining(input));
});

it('edits and deletes optimistically', async () => {
  const { state } = await loaded();
  state.down = 'NETWORK';
  await act(() => hooks.update.mutateAsync({ id: tx().id, patch: { amountCents: 999 } }));
  expect(notes()).toBe('Lidl:999');
  await act(() => hooks.remove.mutateAsync({ id: tx().id }));
  expect(notes()).toBe('');
});

it('reloads the balance after a write and after a settings change', async () => {
  const { state } = await loaded();
  state.balance = 200;
  await act(() => hooks.add.mutateAsync(input));
  await waitFor(() => expect(screen.getByTestId('balance')).toHaveTextContent('200'));
  state.balance = 300;
  await act(() => hooks.settings.mutateAsync({ openingBalanceCents: 1 }));
  await waitFor(() => expect(screen.getByTestId('balance')).toHaveTextContent('300'));
});

it('retries a backed-off op by timer', async () => {
  const { state, queue } = await loaded();
  state.down = 'INTERNAL';
  await act(() => hooks.add.mutateAsync(input));
  state.down = '';
  await waitFor(async () => expect(await queue.pendingCount()).toBe(0), { timeout: 4000 });
}, 10000);

it.each(['online', 'focus'])('flushes on %s', async (event) => {
  const { state, queue } = await loaded();
  state.down = 'NETWORK';
  await act(() => hooks.add.mutateAsync(input));
  state.down = '';
  act(() => void window.dispatchEvent(new Event(event)));
  await waitFor(async () => expect(await queue.pendingCount()).toBe(0));
});

describe('useRangeTransactions', () => {
  function Range({ from, to }: { from: string; to: string }) {
    const range = useRangeTransactions(from, to);
    return <p data-testid="range">{range.data?.map((t) => t.date).join(',')}</p>;
  }
  const rows = [tx({ id: 'a', date: '2026-01-05' }), tx({ id: 'b', date: '2026-02-05' }), tx({ id: 'c', date: '2026-02-25' })];
  const fakes = () =>
    dataFakes((_action, p: never) => {
      const { from, to } = p as { from: string; to: string };
      return rows.filter((r) => r.date >= from && r.date <= to);
    });

  it('loads month by month and trims to the range', async () => {
    const { call } = renderData(<Range from="2026-01-01" to="2026-02-10" />, fakes());
    await waitFor(() => expect(screen.getByTestId('range')).toHaveTextContent('2026-01-05,2026-02-05'));
    expect(call.mock.calls.map(([, p]) => p)).toEqual([
      { from: '2026-01-01', to: '2026-01-31' },
      { from: '2026-02-01', to: '2026-02-28' },
    ]);
  });

  it('asks once for a very long range', async () => {
    const { call } = renderData(<Range from="0000-01-01" to="9999-12-31" />, fakes());
    await waitFor(() => expect(screen.getByTestId('range')).toHaveTextContent('2026-02-25'));
    expect(call).toHaveBeenCalledTimes(1);
  });
});

it('keeps a moved entry out of its old month after a second queued edit', async () => {
  function Months() {
    const march = useMonthTransactions('2026-03');
    const april = useMonthTransactions('2026-04');
    Object.assign(hooks, { update: useUpdateTransaction(), remove: useDeleteTransaction() });
    const list = (rows?: { note: string }[]) => rows?.map((t) => t.note).join(',') ?? '';
    return <p data-testid="months">{`${list(march.data)}|${list(april.data)}`}</p>;
  }
  const fakes = dataFakes((action, payload: never) => {
    if (action !== 'listTransactions') throw new ApiError('NETWORK', 'down');
    return (payload as { from: string }).from === '2026-03-01' ? [tx()] : [];
  });
  renderData(<Months />, fakes);
  const months = () => screen.getByTestId('months').textContent;
  await waitFor(() => expect(months()).toBe('Lidl|'));

  await act(() => hooks.update.mutateAsync({ id: tx().id, patch: { date: '2026-04-02' } }));
  await act(() => hooks.update.mutateAsync({ id: tx().id, patch: { note: 'Aldi' } }));
  expect(months()).toBe('|Aldi');

  await act(() => hooks.remove.mutateAsync({ id: tx().id }));
  await act(() => hooks.update.mutateAsync({ id: tx().id, patch: { note: 'Rewe' } }));
  expect(months()).toBe('|');
});
