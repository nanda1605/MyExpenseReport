import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ApiError } from '../../api/client';
import { AppRoutes } from '../../app/routes';
import type { Category } from '../../domain/types';
import { tx } from '../../test/data';
import { dataFakes, renderData } from '../../test/renderData';

// The chart is Recharts' business; here only what it is given matters.
vi.mock('./DonutChart', () => ({
  default: ({ slices }: { slices: { name: string; cents: number; color: string }[] }) => (
    <p data-testid="donut">{slices.map((s) => `${s.name} ${s.cents} ${s.color}`).join('; ')}</p>
  ),
}));

// Today is Tuesday 10 March 2026. Only the date is faked: the timers stay real.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 2, 10, 12));
});
afterEach(() => vi.useRealTimers());

const category = (id: string, name: string, color: string, type: Category['type'] = 'expense'): Category => ({
  id,
  name,
  type,
  icon: `icon-${id}`,
  color,
  order: 0,
  archived: false,
});
const CATEGORIES = [
  category('food', 'Food', '#111111'),
  category('rent', 'Rent', '#222222'),
  category('salary', 'Salary', '#333333', 'income'),
];

const ROWS = [
  tx({ id: 'tx-00000001', date: '2026-03-05', amountCents: 20000, category: 'food' }),
  tx({ id: 'tx-00000002', date: '2026-03-06', amountCents: 10000, category: 'food' }),
  tx({ id: 'tx-00000003', date: '2026-03-01', amountCents: 70000, category: 'rent' }),
  tx({ id: 'tx-00000004', date: '2026-03-02', type: 'income', amountCents: 200000, category: 'salary' }),
  tx({ id: 'tx-00000005', date: '2026-02-27', amountCents: 999, category: 'gone' }),
];

function open(path = '/report', refuse: string[] = []) {
  const fakes = dataFakes((action, payload: never) => {
    const { from, to, date } = (payload ?? {}) as { from: string; to: string; date: string };
    if (refuse.includes(action)) throw new ApiError('VALIDATION', 'refused by the server');
    if (action === 'listCategories') return CATEGORIES;
    if (action === 'listTransactions') return ROWS.filter((t) => t.date >= from && t.date <= to);
    if (action === 'getBalanceBefore') {
      const earlier = ROWS.filter((t) => t.date < date);
      return { cents: earlier.reduce((sum, t) => sum + (t.type === 'income' ? t.amountCents : -t.amountCents), 100000) };
    }
    return {};
  });
  renderData(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
  );
  return fakes;
}

const figure = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling!;
const rows = () => within(screen.getByRole('list', { name: 'By category' })).getAllByRole('listitem');
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));

async function loaded(path?: string, listed = 'Rent') {
  open(path);
  await waitFor(() => expect(figure('Previous balance')).not.toHaveTextContent('—'));
  await screen.findByText(listed);
}

it('shows the current month with its five figures', async () => {
  await loaded();
  expect(screen.getByRole('heading', { name: 'March 2026' })).toBeInTheDocument();
  expect(figure('Expense')).toHaveTextContent('1.000,00');
  expect(figure('Income')).toHaveTextContent('2.000,00');
  expect(figure('Net')).toHaveTextContent('1.000,00');
  expect(figure('Previous balance')).toHaveTextContent('990,01');
  expect(figure('Balance')).toHaveTextContent('1.990,01');
});

it('lists the expense categories, largest first, with icon, amount and share', async () => {
  await loaded();
  expect(screen.getByRole('button', { name: 'Expense' })).toHaveAttribute('aria-pressed', 'true');
  expect(rows()).toHaveLength(2);
  expect(rows()[0]).toHaveTextContent(/icon-rent.*Rent.*700,00.*70 %/);
  expect(rows()[1]).toHaveTextContent(/icon-food.*Food.*300,00.*30 %/);
});

it('gives the chart the same categories, in their colours', async () => {
  await loaded();
  expect(await screen.findByTestId('donut')).toHaveTextContent('Rent 70000 #222222; Food 30000 #111111');
});

it('switches to income', async () => {
  await loaded();
  await click('Income');
  expect(screen.getByRole('button', { name: 'Income' })).toHaveAttribute('aria-pressed', 'true');
  expect(rows()).toHaveLength(1);
  expect(rows()[0]).toHaveTextContent(/Salary.*2\.000,00.*100 %/);
  expect(screen.getByTestId('donut')).toHaveTextContent('Salary 200000 #333333');
});

it('moves between months, keeping the tab', async () => {
  await loaded();
  await click('Previous month');
  expect(screen.getByRole('heading', { name: 'February 2026' })).toBeInTheDocument();
  await waitFor(() => expect(rows()).toHaveLength(1));
  expect(rows()[0]).toHaveTextContent(/Unknown category.*9,99.*100 %/);
  await click('Income');
  expect(screen.getByText('No income this month.')).toBeInTheDocument();
  expect(screen.queryByTestId('donut')).not.toBeInTheDocument();
  await click('Next month');
  expect(screen.getByRole('button', { name: 'Income' })).toHaveAttribute('aria-pressed', 'true');
});

it('takes month and tab from the address', async () => {
  await loaded('/report?month=2026-03&type=income', 'Salary');
  expect(screen.getByRole('button', { name: 'Income' })).toHaveAttribute('aria-pressed', 'true');
});

it('ignores a month and a tab that do not exist', async () => {
  await loaded('/report?month=2026-13&type=gifts');
  expect(screen.getByRole('heading', { name: 'March 2026' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Expense' })).toHaveAttribute('aria-pressed', 'true');
});

it('says why a month could not be loaded, and shows no zeros for it', async () => {
  open('/report', ['listTransactions']);
  expect(await screen.findByRole('alert')).toHaveTextContent('refused by the server');
  expect(figure('Expense')).toHaveTextContent('—');
  expect(screen.queryByText(/No expenses/)).not.toBeInTheDocument();
});
