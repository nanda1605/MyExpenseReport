import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ApiError } from '../../api/client';
import { AppRoutes } from '../../app/routes';
import type { Category } from '../../domain/types';
import { tx } from '../../test/data';
import { dataFakes, renderData } from '../../test/renderData';

// The charts are Recharts' business; here only what they are given matters.
vi.mock('./DonutChart', () => ({ default: () => null }));
vi.mock('./MonthlyBars', () => ({
  default: ({ points }: { points: { label: string; income: number; expense: number }[] }) => (
    <p data-testid="bars">{points.map((p) => `${p.label} ${p.income}/${p.expense}`).join('; ')}</p>
  ),
}));
vi.mock('./TrendLine', () => ({
  default: ({ points }: { points: { label: string; cents: number }[] }) => (
    <p data-testid="trend">{points.map((p) => `${p.label} ${p.cents}`).join('; ')}</p>
  ),
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 2, 10, 12));
});
afterEach(() => vi.useRealTimers());

const category = (id: string, name: string, type: Category['type'] = 'expense'): Category => ({
  id,
  name,
  type,
  icon: `icon-${id}`,
  color: '#111111',
  order: 0,
  archived: false,
});
const CATEGORIES = [category('food', 'Food'), category('rent', 'Rent'), category('salary', 'Salary', 'income')];

const theirs = { createdBy: 'partner@example.com', createdByName: 'Partner 2' };
const row = (n: number, date: string, amountCents: number, categoryId: string, change = {}) =>
  tx({ id: `tx-${String(n).padStart(8, '0')}`, date, amountCents, category: categoryId, note: `note ${n}`, ...change });

const ROWS = [
  row(1, '2026-01-01', 70000, 'rent'),
  row(2, '2026-02-28', 1999, 'food'),
  row(3, '2026-03-05', 1001, 'food', theirs),
  row(4, '2026-12-31', 500, 'food'),
  row(5, '2026-03-02', 200000, 'salary', { type: 'income' }),
  row(6, '2025-06-15', 4200, 'food'),
  row(7, '2025-12-31', 1, 'rent'),
];

function open(path = '/report?view=annual', fail: (from: string) => boolean = () => false, rows = ROWS) {
  const fakes = dataFakes((action, payload: never) => {
    const { from, to } = (payload ?? {}) as { from: string; to: string };
    if (action === 'listCategories') return CATEGORIES;
    if (action === 'listTransactions') {
      if (fail(from)) throw new ApiError('VALIDATION', 'refused by the server');
      return rows.filter((t) => t.date >= from && t.date <= to);
    }
    if (action === 'getBalanceBefore') return { cents: 0 };
    return [];
  });
  renderData(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
  );
}

const figure = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling!;
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const table = () => screen.getByRole('table', { name: /by month/ });
const cells = (name: string | RegExp) =>
  within(within(table()).getByRole('row', { name }))
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
const euros = (text: string) => Number(text.replace(/[^\d,-]/g, '').replace(',', '.'));

async function loaded(path?: string, expense = '735,00') {
  open(path);
  await waitFor(() => expect(figure('Expense')).toHaveTextContent(expense));
  await screen.findByRole('option', { name: 'Food' });
}

it('[US-3] shows a year total equal to the sum of its twelve monthly reports', async () => {
  open('/report?month=2026-01');
  let sum = 0;
  for (let month = 1; month <= 12; month += 1) {
    await waitFor(() => expect(figure('Expense')).not.toHaveTextContent('—'));
    sum += Math.round(euros(figure('Expense').textContent!) * 100);
    if (month < 12) await click('Next month');
  }
  await click('Annual');
  await waitFor(() => expect(figure('Expense')).not.toHaveTextContent('—'));
  expect(sum).toBe(73500);
  expect(Math.round(euros(figure('Expense').textContent!) * 100)).toBe(sum);
});

it('switches between monthly and annual, keeping the month', async () => {
  open('/report?month=2025-06');
  expect(await screen.findByRole('button', { name: 'Monthly' })).toHaveAttribute('aria-pressed', 'true');
  await click('Annual');
  expect(screen.getByRole('heading', { name: '2025' })).toBeInTheDocument();
  await click('Monthly');
  expect(screen.getByRole('heading', { name: 'June 2025' })).toBeInTheDocument();
});

it('shows income, expense and net for the year, without balances', async () => {
  await loaded();
  expect(screen.getByRole('heading', { name: '2026' })).toBeInTheDocument();
  expect(figure('Income')).toHaveTextContent('2.000,00');
  expect(figure('Net')).toHaveTextContent('1.265,00');
  expect(screen.queryByText('Balance', { selector: 'dt' })).not.toBeInTheDocument();
});

it('lists the categories, and a table of category by month with totals', async () => {
  await loaded();
  const list = within(screen.getByRole('list', { name: 'By category' })).getAllByRole('listitem');
  expect(list[0]).toHaveTextContent(/Rent.*700,00/);
  expect(list[1]).toHaveTextContent(/Food.*35,00/);
  expect(cells(/^Food/)).toEqual(['', '19,99', '10,01', '', '', '', '', '', '', '', '', '5,00', '35,00']);
  expect(cells(/^Total/)).toEqual(['700,00', '19,99', '10,01', '', '', '', '', '', '', '', '', '5,00', '735,00']);
});

it('gives the bar chart the twelve months, and says them in a table too', async () => {
  await loaded();
  expect(await screen.findByTestId('bars')).toHaveTextContent('Jan 0/70000; Feb 0/1999; Mar 200000/1001;');
  const spoken = screen.getByRole('table', { name: /Income and expense 2026/ });
  expect(within(spoken).getByRole('row', { name: /^Mar/ })).toHaveTextContent(/2\.000,00.*10,01/);
});

it('moves by year', async () => {
  await loaded();
  await click('Previous year');
  expect(screen.getByRole('heading', { name: '2025' })).toBeInTheDocument();
  await waitFor(() => expect(figure('Expense')).toHaveTextContent('42,01'));
  await click('Next year');
  expect(screen.getByRole('heading', { name: '2026' })).toBeInTheDocument();
});

it('applies the member filter', async () => {
  await loaded();
  await click('Partner');
  expect(figure('Expense')).toHaveTextContent('10,01');
  expect(figure('Income')).toHaveTextContent('0,00');
});

it('applies the category filter to everything', async () => {
  await loaded();
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'Food');
  expect(figure('Expense')).toHaveTextContent('35,00');
  expect(figure('Income')).toHaveTextContent('0,00');
  expect(within(table()).queryByRole('row', { name: /^Rent/ })).not.toBeInTheDocument();
});

it('shows a custom range, with a table for each year in it', async () => {
  await loaded();
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2025-12-01' } });
  expect(screen.getByText('Choose both dates for a range.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-02-28' } });
  expect(screen.getByRole('heading', { name: '1 Dec 2025 – 28 Feb 2026' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Previous year' })).not.toBeInTheDocument();
  await waitFor(() => expect(figure('Expense')).toHaveTextContent('720,00'));
  expect(screen.getByRole('table', { name: 'Expense by month 2025' })).toBeInTheDocument();
  expect(screen.getByRole('table', { name: 'Expense by month 2026' })).toBeInTheDocument();
  await click('Clear dates');
  expect(screen.getByRole('heading', { name: '2026' })).toBeInTheDocument();
});

it('says when the range ends before it starts, and keeps showing the year', async () => {
  await loaded('/report?view=annual&from=2026-05-01&to=2026-04-01');
  expect(screen.getByText('The first date is after the last.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '2026' })).toBeInTheDocument();
});

it('opens a category with its monthly trend and its transactions', async () => {
  await loaded();
  await click(/Food/);
  expect(await screen.findByTestId('trend')).toHaveTextContent('Jan 0; Feb 1999; Mar 1001; Apr 0;');
  expect(within(screen.getByRole('list', { name: 'Entries' })).getAllByRole('listitem')).toHaveLength(3);
  expect(screen.queryByRole('group', { name: 'View' })).not.toBeInTheDocument();
  await click('Back to report');
  expect(screen.getByRole('button', { name: /Food/ })).toHaveFocus();
  expect(screen.getByRole('heading', { name: '2026' })).toBeInTheDocument();
});

// A total of some months must not pass for the year's.
it('shows no totals while a month of the year is missing', async () => {
  open('/report?view=annual', (from) => from === '2026-03-01');
  expect(await screen.findByRole('alert')).toHaveTextContent('refused by the server');
  expect(figure('Expense')).toHaveTextContent('—');
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'By category' })).not.toBeInTheDocument();
});

// A correction can bring a category to nothing for the year; its months still have to show.
it('keeps a category whose entries cancel out in the table', async () => {
  const rows = [row(1, '2026-01-10', 10000, 'food'), row(2, '2026-02-10', -10000, 'food'), row(3, '2026-02-11', 500, 'rent')];
  open('/report?view=annual', () => false, rows);
  await screen.findByRole('option', { name: 'Food' });
  await waitFor(() => expect(cells(/^Food/)).toEqual(['100,00', '-100,00', '', '', '', '', '', '', '', '', '', '', '0,00']));
  expect(cells(/^Total/)).toEqual(['100,00', '-95,00', '', '', '', '', '', '', '', '', '', '', '5,00']);
});

it('still shows that table when everything cancels out', async () => {
  const rows = [row(1, '2026-01-10', 10000, 'food'), row(2, '2026-02-10', -10000, 'food')];
  open('/report?view=annual', () => false, rows);
  await screen.findByRole('option', { name: 'Food' });
  await waitFor(() => expect(cells(/^Total/).at(-1)).toBe('0,00'));
  expect(screen.queryByText('No expenses in this period.')).not.toBeInTheDocument();
});

it('keeps the annual choices through changes in the monthly view', async () => {
  await loaded();
  await click('Previous year');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'Food');
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2025-01-01' } });
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2025-06-30' } });
  await click('Monthly');
  await click('Next month');
  await click('Income');
  await click('Previous month');
  await click('Annual');
  expect(screen.getByRole('heading', { name: '1 Jan 2025 – 30 Jun 2025' })).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Category' })).toHaveValue('food');
  await click('Clear dates');
  expect(screen.getByRole('heading', { name: '2025' })).toBeInTheDocument();
});

it('keeps them through a category opened in the monthly view', async () => {
  await loaded('/report?view=annual&year=2025&only=food', '42,00');
  await click('Monthly');
  await userEvent.click(await screen.findByRole('button', { name: /Food/ }));
  await click('Back to report');
  await click('Annual');
  expect(screen.getByRole('heading', { name: '2025' })).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Category' })).toHaveValue('food');
});
