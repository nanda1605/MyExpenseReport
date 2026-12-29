import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ApiError } from '../../api/client';
import { AppRoutes } from '../../app/routes';
import type { Auth } from '../../auth/useAuth';
import type { QueuedOp } from '../../data/offlineQueue';
import { onSentToCache } from '../../data/queryClient';
import type { Category } from '../../domain/types';
import { formatLocalDate, todayLocal } from '../../lib/dates';
import { tx } from '../../test/data';
import { dataFakes, renderData } from '../../test/renderData';
import { InputForm } from './InputForm';

const category = (id: string, name: string, change: Partial<Category> = {}): Category => ({
  id,
  name,
  type: 'expense',
  icon: '🛒',
  color: '#b91c1c',
  order: 0,
  archived: false,
  ...change,
});

const CATEGORIES = [
  category('groceries', 'Groceries', { order: 0 }),
  category('food', 'Food', { order: 1 }),
  category('old', 'Old', { archived: true }),
  category('salary', 'Salary', { type: 'income' }),
];

function server(add: (row: unknown) => unknown = (row) => row) {
  return dataFakes((action, payload) => {
    if (action === 'listCategories') return CATEGORIES;
    if (action === 'addTransaction') return add(payload);
    return [];
  });
}

function open(fakes = server(), { date = '2026-03-05', auth = {} as Partial<Auth> } = {}) {
  return renderData(
    <MemoryRouter>
      <InputForm defaultDate={date} />
    </MemoryRouter>,
    fakes,
    auth,
  );
}

const amount = () => screen.getByRole('textbox', { name: /Amount/ });
const note = () => screen.getByRole('textbox', { name: 'Note' });
const date = () => screen.getByLabelText('Date');
const submit = () => screen.getByRole('button', { name: 'Add' });
const tile = (name: string) => screen.findByRole('button', { name });
const grid = () => screen.getByRole('group', { name: 'Category' });
const tiles = () => within(grid()).getAllByRole('button').map((button) => button.textContent);
const adds = (call: ReturnType<typeof dataFakes>['call']) =>
  call.mock.calls.filter(([action]) => action === 'addTransaction').map(([, row]) => row);

async function fill(value = '12,50', name = 'Food') {
  await userEvent.click(await tile(name));
  await userEvent.type(amount(), value);
}

it('swaps the category grid with the Expense | Income toggle', async () => {
  open();
  await tile('Food');
  expect(tiles()).toEqual(['🛒Food', '🛒Groceries']);
  expect(grid()).toHaveClass('grid-cols-3');

  await userEvent.click(screen.getByRole('button', { name: 'Income' }));
  expect(tiles()).toEqual(['🛒Salary']);
  expect(screen.getByRole('button', { name: 'Income' })).toHaveAttribute('aria-pressed', 'true');
});

it('steps the date by a day and shows the weekday', async () => {
  open(server(), { date: '2026-03-01' });
  expect(await screen.findByText('(Sunday)')).toBeInTheDocument();
  expect(date()).toHaveAttribute('type', 'date');

  await userEvent.click(screen.getByRole('button', { name: 'Previous day' }));
  expect(date()).toHaveValue('2026-02-28');
  expect(screen.getByText('(Saturday)')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Next day' }));
  await userEvent.click(screen.getByRole('button', { name: 'Next day' }));
  expect(date()).toHaveValue('2026-03-02');
});

it.each([undefined, 'soon', '2026-02-30'])('starts on today when given %s', async (given) => {
  renderData(
    <MemoryRouter>
      <InputForm defaultDate={given} />
    </MemoryRouter>,
    server(),
  );
  expect(await screen.findByLabelText('Date')).toHaveValue(todayLocal());
});

it('asks for a number pad and shows the currency', async () => {
  open();
  await tile('Food');
  expect(amount()).toHaveAttribute('inputMode', 'decimal');
  expect(screen.getByText('€')).toBeInTheDocument();
});

it.each(['0', '-5', '12.50', 'abc'])('does not add the amount "%s"', async (value) => {
  const { call } = open();
  await fill(value);
  expect(submit()).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('greater than 0');
  await userEvent.type(amount(), '{Enter}');
  expect(adds(call)).toEqual([]);
});

it('asks for a category', async () => {
  open();
  await tile('Food');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await userEvent.type(amount(), '5');
  expect(submit()).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a category');
});

it('asks for a date when it was cleared', async () => {
  open();
  await fill();
  fireEvent.change(date(), { target: { value: '' } });
  expect(submit()).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a date');
});

it('forgets the category when the type changes', async () => {
  open();
  await fill();
  await userEvent.click(screen.getByRole('button', { name: 'Income' }));
  expect(submit()).toBeDisabled();
});

it('adds the entry in cents, then resets everything but the date', async () => {
  const { call } = open();
  await fill('1.234,5');
  await userEvent.type(note(), '  Lidl ');
  await userEvent.click(screen.getByRole('button', { name: 'Previous day' }));
  expect(await tile('Food')).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(submit());

  await waitFor(() => expect(adds(call)).toHaveLength(1));
  expect(adds(call)[0]).toMatchObject({
    date: '2026-03-04',
    type: 'expense',
    amountCents: 123450,
    category: 'food',
    note: 'Lidl',
    source: 'manual',
  });
  expect(amount()).toHaveValue('');
  expect(note()).toHaveValue('');
  expect(await tile('Food')).toHaveAttribute('aria-pressed', 'false');
  expect(date()).toHaveValue('2026-03-04');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('is ready for the next entry before the server answers', async () => {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  const fakes = server((row) => answered.then(() => row));
  open(fakes);
  await fill();
  await userEvent.click(submit());
  expect(amount()).toHaveValue('');
  await fill('3', 'Groceries');
  await userEvent.click(submit());
  await act(async () => answer());
  await waitFor(() => expect(adds(fakes.call)).toHaveLength(2));
});

it('queues the entry without a connection', async () => {
  const fakes = server();
  fakes.client.setQueryData(['categories'], CATEGORIES);
  open(fakes, { auth: { status: 'offline' } });
  await fill();
  await userEvent.click(submit());
  await waitFor(async () => expect(await fakes.queue.pendingCount()).toBe(1));
  expect(adds(fakes.call)).toEqual([]);
});

it('says which entry the server refused', async () => {
  open(
    server(() => {
      throw new ApiError('VALIDATION', 'unknown category');
    }),
  );
  await fill();
  await userEvent.click(submit());
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('12,50');
  expect(alert).toHaveTextContent('unknown category');
});

it('says so when the categories were never loaded on this device', async () => {
  open(server(), { auth: { status: 'offline' } });
  expect(await screen.findByText('Connect to load the categories.')).toBeInTheDocument();
});

it('takes the date of the Input route from ?date=', async () => {
  renderData(
    <MemoryRouter initialEntries={['/?date=2026-01-15']}>
      <AppRoutes />
    </MemoryRouter>,
    server(),
  );
  expect(await screen.findByLabelText('Date')).toHaveValue('2026-01-15');
  await userEvent.click(screen.getByRole('link', { name: 'Input' }));
  expect(date()).toHaveValue(todayLocal());
});

it('keeps a refused entry in view after Input was left', async () => {
  let refuse!: () => void;
  const refused = new Promise<void>((resolve) => (refuse = resolve));
  const fakes = server(() =>
    refused.then(() => {
      throw new ApiError('VALIDATION', 'unknown category');
    }),
  );
  renderData(
    <MemoryRouter>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
  );
  await fill();
  await userEvent.type(note(), 'Lidl');
  await userEvent.click(submit());
  await waitFor(() => expect(adds(fakes.call)).toHaveLength(1));
  await userEvent.click(screen.getByRole('link', { name: 'Calendar' }));
  await act(async () => refuse());

  await userEvent.click(await screen.findByRole('button', { name: /1 failed/ }));
  const list = screen.getByRole('dialog');
  expect(list).toHaveTextContent('12,50');
  expect(list).toHaveTextContent('Lidl');
  expect(list).toHaveTextContent('unknown category');
});

describe('note suggestions', () => {
  const past = (note: string, change: Parameters<typeof tx>[0] = {}) =>
    tx({ id: note, note, date: todayLocal(), category: 'groceries', amountCents: 123450, ...change });

  function withHistory(...rows: ReturnType<typeof tx>[]) {
    return dataFakes((action, payload: { from: string; to: string }) => {
      if (action === 'listCategories') return CATEGORIES;
      if (action === 'listTransactions') return rows.filter((r) => r.date >= payload.from && r.date <= payload.to);
      return payload;
    });
  }

  const suggestions = () => screen.queryByRole('list', { name: 'Suggestions' });
  const suggestion = (name: RegExp) => screen.findByRole('button', { name });

  it('fills in the note, category and amount of the one picked', async () => {
    const { call } = open(withHistory(past('Lidl')));
    await tile('Food');
    await userEvent.type(note(), 'li');
    await userEvent.click(await suggestion(/Lidl.*1\.234,50/));

    expect(note()).toHaveValue('Lidl');
    expect(amount()).toHaveValue('1.234,50');
    expect(await tile('Groceries')).toHaveAttribute('aria-pressed', 'true');
    expect(suggestions()).not.toBeInTheDocument();
    await userEvent.click(submit());
    await waitFor(() => expect(adds(call)).toHaveLength(1));
    expect(adds(call)[0]).toMatchObject({ note: 'Lidl', amountCents: 123450, category: 'groceries' });
  });

  it('asks for a category when the one last used has been archived', async () => {
    open(withHistory(past('Lidl', { category: 'old' })));
    await tile('Food');
    await userEvent.type(note(), 'li');
    await userEvent.click(await suggestion(/Lidl/));
    expect(submit()).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a category');
  });

  it('can be reached with the keyboard, and closes when the note is left', async () => {
    open(withHistory(past('Lidl')));
    await tile('Food');
    await userEvent.type(note(), 'li');
    await suggestion(/Lidl/);
    await userEvent.tab();
    expect(await suggestion(/Lidl/)).toHaveFocus();
    await userEvent.tab();
    expect(suggestions()).not.toBeInTheDocument();
  });

  it('looks back over this month and the two before', async () => {
    const { call } = open(withHistory());
    await tile('Food');
    const asked = () => call.mock.calls.filter(([action]) => action === 'listTransactions');
    await waitFor(() => expect(asked()).toHaveLength(3));
  });

  it('works without a connection from what is cached', async () => {
    const fakes = withHistory(past('Lidl'));
    fakes.client.setQueryData(['categories'], CATEGORIES);
    const first = open(fakes);
    await screen.findByRole('textbox', { name: 'Note' });
    await userEvent.type(note(), 'li');
    await suggestion(/Lidl/);
    first.view.unmount();

    open(fakes, { auth: { status: 'offline' } });
    await userEvent.type(await screen.findByRole('textbox', { name: 'Note' }), 'li');
    expect(await suggestion(/Lidl/)).toBeInTheDocument();
  });
});

describe('suggestions from months cached earlier', () => {
  // Offline, with one entry cached from a month well before the three that Input loads.
  function openOffline(fakes = server()) {
    const then = new Date();
    then.setMonth(then.getMonth() - 4, 15);
    const date = formatLocalDate(then);
    const old = tx({ id: 'tx-old-00001', date, note: 'Chimney sweep', category: 'food' });
    const month = date.slice(0, 7);
    fakes.client.setQueryData(['categories'], CATEGORIES);
    fakes.client.setQueryData(['transactions', `${month}-01`, `${month}-28`], [old]);
    open(fakes, { auth: { status: 'offline' } });
    return { fakes, old };
  }

  const typeNote = async () => userEvent.type(await screen.findByRole('textbox', { name: 'Note' }), 'chim');

  it('offers a note from one of them', async () => {
    openOffline();
    await typeNote();
    expect(await screen.findByRole('button', { name: /Chimney sweep/ })).toBeInTheDocument();
  });

  it('does not offer an entry that is waiting to be deleted', async () => {
    const fakes = server();
    await fakes.queue.enqueue({ opId: '1', action: 'deleteTransaction', payload: { id: 'tx-old-00001' } });
    openOffline(fakes);
    await typeNote();
    expect(screen.queryByRole('list', { name: 'Suggestions' })).not.toBeInTheDocument();
  });
});

describe('suggestions where cached ranges overlap', () => {
  // A wide range cached an hour ago still holds an entry that a later load of its month does not.
  function cacheDeletedEntry() {
    const fakes = server();
    const gone = tx({ id: 'tx-gone-0001', date: '2026-01-10', note: 'Chimney sweep', category: 'food' });
    const hourAgo = Date.now() - 3_600_000;
    fakes.client.setQueryData(['categories'], CATEGORIES);
    // The stale list is created last, so that only its age puts it first.
    fakes.client.setQueryData(['transactions', '2026-01-01', '2026-01-31'], [], { updatedAt: hourAgo + 1000 });
    fakes.client.setQueryData(['transactions', '2026-01-01', '2026-12-31'], [gone], { updatedAt: hourAgo });
    return fakes;
  }

  async function expectNoSuggestion(fakes: ReturnType<typeof server>) {
    open(fakes, { auth: { status: 'offline' } });
    await userEvent.type(await screen.findByRole('textbox', { name: 'Note' }), 'chim');
    expect(screen.queryByRole('list', { name: 'Suggestions' })).not.toBeInTheDocument();
  }

  it('does not offer an entry that a newer list of its month no longer has', async () => {
    await expectNoSuggestion(cacheDeletedEntry());
  });

  it('still does not after a queued write was sent', async () => {
    const fakes = cacheDeletedEntry();
    const sent = tx({ id: 'tx-sent-0001', date: '2026-06-01', note: 'Bread' });
    await onSentToCache(fakes.client)({} as QueuedOp, sent);
    await expectNoSuggestion(fakes);
  });
});

const undo = () => screen.queryByRole('button', { name: 'Undo' });
const writes = (call: ReturnType<typeof dataFakes>['call']) =>
  call.mock.calls
    .filter(([action]) => action === 'addTransaction' || action === 'deleteTransaction')
    .map(([action, payload]) => [action, (payload as { id: string }).id]);

it('confirms an added entry and deletes it on Undo', async () => {
  const { call } = open();
  await fill();
  expect(undo()).not.toBeInTheDocument();
  await userEvent.click(submit());
  expect(screen.getByText(/^Added .*12,50/)).toBeInTheDocument();

  await userEvent.click(undo()!);
  await waitFor(() => expect(writes(call)).toHaveLength(2));
  const [[, id]] = writes(call);
  expect(writes(call)).toEqual([
    ['addTransaction', id],
    ['deleteTransaction', id],
  ]);
  expect(screen.getByText('Entry removed')).toBeInTheDocument();
});

it('offers Undo before the server answers, and sends the delete after the add', async () => {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  const fakes = server((row) => answered.then(() => row));
  open(fakes);
  await fill();
  await userEvent.click(submit());
  await userEvent.click(undo()!);
  expect(writes(fakes.call).map(([action]) => action)).toEqual(['addTransaction']);

  await act(async () => answer());
  await waitFor(() => expect(writes(fakes.call).map(([action]) => action)).toEqual(['addTransaction', 'deleteTransaction']));
});

it('offers no Undo for an entry the server refused', async () => {
  open(
    server(() => {
      throw new ApiError('VALIDATION', 'unknown category');
    }),
  );
  await fill();
  await userEvent.click(submit());
  expect(await screen.findByRole('alert')).toHaveTextContent('unknown category');
  expect(undo()).not.toBeInTheDocument();
  expect(screen.queryByText(/^Added/)).not.toBeInTheDocument();
});
