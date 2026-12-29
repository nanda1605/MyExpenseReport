import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from '../../app/routes';
import type { Category } from '../../domain/types';
import type { Transaction } from '../../domain/transaction';
import { addMonths, todayLocal } from '../../lib/dates';
import { tx } from '../../test/data';
import { dataFakes, renderData } from '../../test/renderData';

const category = (id: string, name: string, change: Partial<Category> = {}): Category => ({
  id,
  name,
  type: 'expense',
  icon: '🛒',
  color: '#111111',
  order: 0,
  archived: false,
  ...change,
});
const CATEGORIES = [category('rent', 'Rent'), category('food', 'Food'), category('old', 'Old', { archived: true })];

const month = todayLocal().slice(0, 7);
const recent = `${addMonths(month, -2)}-10`;
const longAgo = `${addMonths(month, -30)}-10`;
const ROWS = [
  tx({ id: '1', date: recent, note: 'REWE Markt', amountCents: 1000 }),
  tx({ id: '2', date: `${month}-01`, note: 'Rent', category: 'rent', amountCents: 80000, createdBy: 'partner@example.com', createdByName: 'Partner' }),
  tx({ id: '3', date: longAgo, note: 'REWE old', amountCents: 2000 }),
];

function Address() {
  const { pathname, search } = useLocation();
  return <output aria-label="Address">{pathname + search}</output>;
}

interface Setup {
  offline?: boolean; // no list of entries ever arrives
  cached?: Transaction[]; // one month the calendar has loaded before
}

async function open(path = '/calendar/search', rows: Transaction[] = ROWS, { offline, cached }: Setup = {}) {
  const fakes = dataFakes((action, payload: never) => {
    if (action === 'listCategories') return CATEGORIES;
    if (action === 'listTransactions') {
      if (offline) return new Promise(() => {});
      const { from, to } = payload as { from: string; to: string };
      return rows.filter((t) => t.date >= from && t.date <= to);
    }
    return [];
  });
  if (cached) {
    const day = cached[0].date.slice(0, 7);
    fakes.client.setQueryData(['transactions', `${day}-01`, `${day}-31`], cached);
  }
  renderData(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <Address />
    </MemoryRouter>,
    fakes,
  );
  await screen.findByRole('heading', { name: 'Search' });
  return fakes;
}

const results = () => within(screen.getByRole('list', { name: 'Results' })).getAllByRole('listitem');
const box = (name: string) => screen.getByRole('textbox', { name });
const choose = (name: string, option: string) => userEvent.selectOptions(screen.getByRole('combobox', { name }), option);
const found = async (...notes: string[]) =>
  waitFor(() => {
    expect(results()).toHaveLength(notes.length);
    notes.forEach((note, i) => expect(results()[i]).toHaveTextContent(note));
  });

it('lists nothing until there is something to search for', async () => {
  await open();
  expect(screen.getByText('Type or choose something to search for.')).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Results' })).not.toBeInTheDocument();
});

it('searches the last 12 months, and all time when asked', async () => {
  await open();
  await userEvent.type(box('Note contains'), 'rewe');
  await found('REWE Markt');
  expect(screen.getByTestId('count')).toHaveTextContent('1 entry');

  await choose('Period', 'All time');
  await found('REWE Markt', 'REWE old');
  expect(screen.getByTestId('count')).toHaveTextContent('2 entries');
});

it('takes own dates', async () => {
  await open();
  await choose('Period', 'Own dates');
  await userEvent.type(screen.getByLabelText('From'), longAgo);
  await userEvent.type(screen.getByLabelText('To'), longAgo);
  await found('REWE old');
});

it('filters by amount, category and member, newest first', async () => {
  await open();
  await userEvent.type(box('Amount from (€)'), '10');
  await found('Rent', 'REWE Markt');
  await userEvent.type(box('Amount to (€)'), '10,00');
  await found('REWE Markt');
  await userEvent.clear(box('Amount to (€)'));
  await choose('Category', 'Rent');
  await found('Rent');
  await choose('Category', 'Any category');
  await userEvent.click(screen.getByRole('button', { name: 'Me' }));
  await found('REWE Markt');
});

it('offers every category, also an archived one', async () => {
  await open();
  await waitFor(() =>
    expect(within(screen.getByRole('combobox', { name: 'Category' })).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Any category',
      'Food',
      'Old',
      'Rent',
    ]),
  );
});

it('says so when an amount cannot be read', async () => {
  await open();
  await userEvent.type(box('Amount from (€)'), 'ten');
  expect(screen.getByRole('alert')).toHaveTextContent('Amounts must be numbers');
  expect(screen.queryByRole('list', { name: 'Results' })).not.toBeInTheDocument();
});

it('says so when nothing matches', async () => {
  await open();
  await userEvent.type(box('Note contains'), 'zzz');
  expect(await screen.findByText('Nothing found.')).toBeInTheDocument();
});

it('keeps the search in the address, and leads to the day of a result', async () => {
  await open();
  await userEvent.type(box('Note contains'), 'rewe');
  await found('REWE Markt');
  expect(screen.getByRole('status', { name: 'Address' })).toHaveTextContent('/calendar/search?q=rewe');
  expect(within(results()[0]).getByRole('link')).toHaveAttribute('href', `/calendar?month=${recent.slice(0, 7)}&day=${recent}`);
});

it('starts from the search in the address', async () => {
  await open('/calendar/search?q=rewe&period=all&max=15');
  await found('REWE Markt');
  expect(box('Note contains')).toHaveValue('rewe');
});

it('shows at most 200 results', async () => {
  await open(
    '/calendar/search?q=x',
    Array.from({ length: 201 }, (_, i) => tx({ id: `r${i}`, date: `${month}-01`, note: 'x' })),
  );
  await waitFor(() => expect(results()).toHaveLength(200));
  expect(screen.getByTestId('count')).toHaveTextContent('201 entries');
  expect(screen.getByText('Showing the newest 200.')).toBeInTheDocument();
});

const lists = (call: ReturnType<typeof dataFakes>['call']) => call.mock.calls.filter(([action]) => action === 'listTransactions');

it('loads no entries until there is something to search for', async () => {
  const { call } = await open();
  await choose('Period', 'All time');
  await userEvent.type(box('Amount from (€)'), 'ten');
  await choose('Period', 'Own dates');
  expect(lists(call)).toHaveLength(0);
  await userEvent.clear(box('Amount from (€)'));
  await userEvent.type(box('Note contains'), 'r');
  await waitFor(() => expect(lists(call).length).toBeGreaterThan(0));
});

it.each(['all', 'year'])('searches what is on this device when the rest cannot be loaded (%s)', async (period) => {
  await open(`/calendar/search?q=rewe&period=${period}`, ROWS, { offline: true, cached: [ROWS[0]] });
  await found('REWE Markt');
  // A part of the entries: counted, not totalled.
  expect(screen.getByTestId('count')).toHaveTextContent(/^1 entry$/);
});
