import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ApiError } from '../../api/client';
import { AppRoutes } from '../../app/routes';
import { useSaveSettings } from '../../data/useReferenceData';
import type { Transaction } from '../../domain/transaction';
import type { Category } from '../../domain/types';
import { tx } from '../../test/data';
import { dataFakes, renderData } from '../../test/renderData';

// Today is Tuesday 10 March 2026. Only the date is faked: the timers stay real.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 2, 10, 12));
});
afterEach(() => vi.useRealTimers());

const category = (id: string, name: string, type: Category['type'] = 'expense'): Category => ({
  id,
  name,
  type,
  icon: '🛒',
  color: '#b91c1c',
  order: 0,
  archived: false,
});
const CATEGORIES = [category('food', 'Food'), category('rent', 'Rent'), category('salary', 'Salary', 'income')];

const ROWS = [
  tx({ id: 'tx-00000001', date: '2026-03-05', amountCents: 1250, category: 'food', note: 'Lidl' }),
  tx({ id: 'tx-00000002', date: '2026-03-05', type: 'income', amountCents: 200000, category: 'salary', note: 'Pay' }),
  tx({ id: 'tx-00000003', date: '2026-03-09', amountCents: 70000, category: 'rent', note: '' }),
  tx({ id: 'tx-00000004', date: '2026-02-27', amountCents: 999, category: 'food', note: 'February' }),
];

// A small Sheet. The balance before a date is the opening balance plus everything earlier.
function server(refuse: string[] = [], rows: Transaction[] = ROWS) {
  const state = { rows: rows.map((row) => ({ ...row })), opening: 100000 };
  const fakes = dataFakes((action, payload: never) => {
    const body = payload as { id: string; from: string; to: string; date: string; patch: Partial<Transaction> };
    if (refuse.includes(action)) throw new ApiError('VALIDATION', 'refused by the server');
    if (action === 'listCategories') return CATEGORIES;
    if (action === 'listUsers') return [];
    if (action === 'listTransactions') return state.rows.filter((t) => !t.deleted && t.date >= body.from && t.date <= body.to);
    if (action === 'getBalanceBefore') {
      const earlier = state.rows.filter((t) => !t.deleted && t.date < body.date);
      return { cents: earlier.reduce((sum, t) => sum + (t.type === 'income' ? t.amountCents : -t.amountCents), state.opening) };
    }
    if (action === 'saveSettings') state.opening = (payload as { openingBalanceCents: number }).openingBalanceCents;
    if (action === 'addTransaction') state.rows.push(payload as never);
    if (action === 'updateTransaction') state.rows = state.rows.map((t) => (t.id === body.id ? { ...t, ...body.patch } : t));
    if (action === 'deleteTransaction') state.rows = state.rows.map((t) => (t.id === body.id ? { ...t, deleted: true } : t));
    return {};
  });
  return { state, fakes };
}

const hooks = {} as { saveSettings: ReturnType<typeof useSaveSettings> };
function SettingsProbe() {
  Object.assign(hooks, { saveSettings: useSaveSettings() });
  return null;
}

function open(path = '/calendar', refuse: string[] = []) {
  const { fakes, state } = server(refuse);
  renderData(
    <MemoryRouter initialEntries={[path]}>
      <SettingsProbe />
      <AppRoutes />
    </MemoryRouter>,
    fakes,
  );
  return { ...fakes, state };
}

const day = (number: number, month = 'March') => screen.getByRole('button', { name: new RegExp(` ${number} ${month} `) });
const summary = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling!;
const detail = () => screen.getByRole('region', { name: /5 March/ });
const sheet = () => screen.getByRole('dialog', { name: 'Edit entry' });
const writes = (call: ReturnType<typeof dataFakes>['call']) =>
  call.mock.calls.filter(([action]) => action === 'updateTransaction' || action === 'deleteTransaction');
const click = (element: Element) => userEvent.click(element);

async function loaded(path?: string, refuse?: string[]) {
  const view = open(path, refuse);
  await waitFor(() => expect(summary('Previous balance')).toHaveTextContent('990,01'));
  await waitFor(() => expect(summary('Expense')).toHaveTextContent('712,50'));
  return view;
}

async function editing(note = 'Lidl') {
  const view = await loaded();
  await click(day(5));
  await click(await within(detail()).findByRole('button', { name: new RegExp(note) }));
  return view;
}

describe('the month', () => {
  it('shows the current month in Monday-first weeks, with the daily totals', async () => {
    await loaded();
    expect(screen.getByRole('heading', { name: 'March 2026' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(day(5)).toHaveTextContent('−12,50');
    expect(day(5)).toHaveTextContent('+2.000,00');
    expect(day(5)).toHaveAccessibleName('Thursday 5 March 2026, expense 12,50 €, income 2.000,00 €');
    expect(day(6)).toHaveAccessibleName('Friday 6 March 2026');
  });

  // Not by colour alone: the signs, and a ring for today.
  it('colours expense red and income blue, and marks today', async () => {
    await loaded();
    expect(within(day(5)).getByText('−12,50')).toHaveClass('text-expense');
    expect(within(day(5)).getByText('+2.000,00')).toHaveClass('text-income');
    expect(day(10)).toHaveAttribute('aria-current', 'date');
    expect(day(9)).not.toHaveAttribute('aria-current');
  });

  it('shows the five summary figures for the month only', async () => {
    await loaded();
    expect(summary('Income')).toHaveTextContent('2.000,00');
    expect(summary('Expense')).toHaveTextContent('712,50');
    expect(summary('Total')).toHaveTextContent('1.287,50');
    expect(summary('Previous balance')).toHaveTextContent('990,01');
    expect(summary('Balance')).toHaveTextContent('2.277,51');
  });

  it('follows a change of the opening balance', async () => {
    await loaded();
    await act(async () => void (await hooks.saveSettings.mutateAsync({ openingBalanceCents: 0 })));
    await waitFor(() => expect(summary('Previous balance')).toHaveTextContent('-9,99'));
    expect(summary('Balance')).toHaveTextContent('1.277,51');
  });

  it('moves by month and by year', async () => {
    await loaded();
    await click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('heading', { name: 'February 2026' })).toBeInTheDocument();
    await waitFor(() => expect(summary('Expense')).toHaveTextContent('9,99'));
    await click(screen.getByRole('button', { name: 'Next month' }));
    await click(screen.getByRole('button', { name: 'Previous year' }));
    expect(screen.getByRole('heading', { name: 'March 2025' })).toBeInTheDocument();
    await click(screen.getByRole('button', { name: 'Next year' }));
    expect(screen.getByRole('heading', { name: 'March 2026' })).toBeInTheDocument();
  });

  it('ignores a month in the address that does not exist', async () => {
    await loaded('/calendar?month=2026-13&day=soon');
    expect(screen.getByRole('heading', { name: 'March 2026' })).toBeInTheDocument();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('links to search', async () => {
    await loaded();
    await click(screen.getByRole('link', { name: 'Search' }));
    expect(screen.getByRole('heading', { name: 'Search' })).toBeInTheDocument();
  });
});

describe('a day', () => {
  it('lists its entries with icon, category, note, amount and the day total', async () => {
    await loaded();
    await click(day(5));
    const items = within(detail()).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('🛒');
    expect(items[0]).toHaveTextContent('Food');
    expect(items[0]).toHaveTextContent('Lidl');
    expect(items[0]).toHaveTextContent('−12,50');
    expect(detail()).toHaveTextContent('Day total: +1.987,50');
  });

  it('says when it has none', async () => {
    await loaded();
    await click(day(6));
    expect(screen.getByRole('region', { name: /6 March/ })).toHaveTextContent('No entries');
  });

  it('[US-1] adds on that date with "+", and shows the entry there', async () => {
    await loaded();
    await click(day(6));
    await click(screen.getByRole('link', { name: 'Add on this day' }));
    expect(screen.getByLabelText('Date')).toHaveValue('2026-03-06');
    await click(await screen.findByRole('button', { name: 'Food' }));
    await userEvent.type(screen.getByRole('textbox', { name: /Amount/ }), '4,20');
    await click(screen.getByRole('button', { name: 'Add' }));

    await click(screen.getByRole('link', { name: 'Calendar' }));
    await waitFor(() => expect(day(6)).toHaveTextContent('−4,20'));
    expect(summary('Expense')).toHaveTextContent('716,70');
  });
});

describe('editing an entry', () => {
  it('opens with the entry filled in', async () => {
    await editing();
    expect(within(sheet()).getByLabelText('Date')).toHaveValue('2026-03-05');
    expect(within(sheet()).getByRole('textbox', { name: /Amount/ })).toHaveValue('12,50');
    expect(within(sheet()).getByRole('textbox', { name: 'Note' })).toHaveValue('Lidl');
    expect(await within(sheet()).findByRole('button', { name: 'Food' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('sends only what changed, and shows it at once', async () => {
    const { call } = await editing();
    const field = within(sheet()).getByRole('textbox', { name: /Amount/ });
    await userEvent.clear(field);
    await userEvent.type(field, '20');
    await click(within(sheet()).getByRole('button', { name: 'Save' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(writes(call)).toHaveLength(1));
    expect(writes(call)[0]).toEqual(['updateTransaction', { id: 'tx-00000001', patch: { amountCents: 2000 } }]);
    await waitFor(() => expect(day(5)).toHaveTextContent('−20,00'));
  });

  it('sends nothing when nothing changed', async () => {
    const { call } = await editing();
    await click(within(sheet()).getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(writes(call)).toEqual([]);
  });

  it('leaves a note with outer spaces alone unless the note was edited', async () => {
    const { call, state } = await editing();
    state.rows[0].note = ' Lidl ';
    await click(within(sheet()).getByRole('button', { name: 'Cancel' }));
    await act(async () => void (await hooks.saveSettings.mutateAsync({ openingBalanceCents: 0 })));
    await waitFor(() => expect(within(detail()).getByRole('button', { name: /Lidl/ }).textContent).toContain(' Lidl '));
    await click(within(detail()).getByRole('button', { name: /Lidl/ }));
    const field = within(sheet()).getByRole('textbox', { name: /Amount/ });
    await userEvent.clear(field);
    await userEvent.type(field, '20');
    await click(within(sheet()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(writes(call)).toHaveLength(1));
    expect(writes(call)[0][1]).toEqual({ id: 'tx-00000001', patch: { amountCents: 2000 } });
  });

  it('trims a note that was edited', async () => {
    const { call } = await editing();
    await userEvent.type(within(sheet()).getByRole('textbox', { name: 'Note' }), ' Nord ');
    await click(within(sheet()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(writes(call)).toHaveLength(1));
    expect(writes(call)[0][1]).toEqual({ id: 'tx-00000001', patch: { note: 'Lidl Nord' } });
  });

  it('keeps Tab and Shift+Tab inside the sheet', async () => {
    await editing();
    await within(sheet()).findByRole('button', { name: 'Food' });
    expect(within(sheet()).getByLabelText('Date')).toHaveFocus();
    const first = within(sheet()).getByRole('button', { name: 'Expense' });
    const last = within(sheet()).getByRole('button', { name: 'Save' });
    last.focus();
    await userEvent.tab();
    expect(first).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(last).toHaveFocus();
    // Focus that was lost, for example by a tap beside the sheet, comes back.
    last.blur();
    await userEvent.tab();
    expect(first).toHaveFocus();
  });

  it('keeps focus in the sheet around the delete question', async () => {
    await editing();
    await click(within(sheet()).getByRole('button', { name: 'Delete' }));
    expect(within(sheet()).getByRole('button', { name: 'Keep' })).toHaveFocus();
    await click(within(sheet()).getByRole('button', { name: 'Keep' }));
    expect(within(sheet()).getByRole('button', { name: 'Delete' })).toHaveFocus();
  });

  it('returns focus to the entry that opened it', async () => {
    await editing();
    await userEvent.keyboard('{Escape}');
    expect(within(detail()).getByRole('button', { name: /Lidl/ })).toHaveFocus();
  });

  it('returns focus to the day when the entry is gone from it', async () => {
    await editing();
    await click(within(sheet()).getByRole('button', { name: 'Delete' }));
    await click(within(sheet()).getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(within(detail()).getAllByRole('listitem')).toHaveLength(1));
    expect(day(5)).toHaveFocus();
  });

  it('needs an amount, and a category of the new type after the type changed', async () => {
    const { call } = await editing();
    const save = () => within(sheet()).getByRole('button', { name: 'Save' });
    await userEvent.clear(within(sheet()).getByRole('textbox', { name: /Amount/ }));
    expect(save()).toBeDisabled();
    await userEvent.type(within(sheet()).getByRole('textbox', { name: /Amount/ }), '5');
    await click(within(sheet()).getByRole('button', { name: 'Income' }));
    expect(save()).toBeDisabled();
    await click(within(sheet()).getByRole('button', { name: 'Salary' }));
    await click(save());
    await waitFor(() => expect(writes(call)).toHaveLength(1));
    expect(writes(call)[0][1]).toEqual({ id: 'tx-00000001', patch: { type: 'income', amountCents: 500, category: 'salary' } });
  });

  it('closes on Cancel or Escape without saving', async () => {
    const { call } = await editing();
    await click(within(sheet()).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await click(within(detail()).getByRole('button', { name: /Lidl/ }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(writes(call)).toEqual([]);
  });

  it('asks before deleting, then removes the entry', async () => {
    const { call } = await editing();
    await click(within(sheet()).getByRole('button', { name: 'Delete' }));
    expect(writes(call)).toEqual([]);
    await click(within(sheet()).getByRole('button', { name: 'Keep' }));
    await click(within(sheet()).getByRole('button', { name: 'Delete' }));
    await click(within(sheet()).getByRole('button', { name: 'Yes, delete' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(writes(call)).toEqual([['deleteTransaction', { id: 'tx-00000001' }]]));
    await waitFor(() => expect(within(detail()).getAllByRole('listitem')).toHaveLength(1));
  });

  it('says which change the server refused', async () => {
    await loaded('/calendar', ['deleteTransaction']);
    await click(day(5));
    await click(within(detail()).getByRole('button', { name: /Lidl/ }));
    await click(within(sheet()).getByRole('button', { name: 'Delete' }));
    await click(within(sheet()).getByRole('button', { name: 'Yes, delete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not deleted: 12,50 € Lidl (refused by the server)');
  });
});
