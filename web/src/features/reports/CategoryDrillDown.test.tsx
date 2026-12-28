import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../app/routes';
import type { Category } from '../../domain/types';
import { tx } from '../../test/data';
import { dataFakes, renderData } from '../../test/renderData';

vi.mock('./DonutChart', () => ({ default: () => null }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 2, 10, 12));
});
afterEach(() => vi.useRealTimers());

const category = (id: string, name: string): Category => ({
  id,
  name,
  type: 'expense',
  icon: `icon-${id}`,
  color: '#111111',
  order: 0,
  archived: false,
});
const partner2 = { createdBy: 'partner2@example.com', createdByName: 'Partner 2' };

const ROWS = [
  tx({ id: 'tx-00000001', date: '2026-03-06', amountCents: 10000, note: 'Aldi', ...partner2 }),
  tx({ id: 'tx-00000002', date: '2026-03-05', amountCents: 2550, note: 'Lidl' }),
  tx({ id: 'tx-00000003', date: '2026-03-07', amountCents: 450, note: 'Bakery' }),
  tx({ id: 'tx-00000004', date: '2026-03-01', amountCents: 70000, category: 'rent', note: 'March rent' }),
  tx({ id: 'tx-00000005', date: '2026-03-02', type: 'income', amountCents: 500, note: 'Refund' }),
  tx({ id: 'tx-00000006', date: '2026-02-27', amountCents: 999, note: 'February' }),
  tx({ id: 'tx-00000007', date: '2026-03-08', amountCents: 123, note: 'Removed', deleted: true }),
];

function open(path = '/report') {
  const fakes = dataFakes((action, payload: never) => {
    const { from, to } = (payload ?? {}) as { from: string; to: string };
    if (action === 'listCategories') return [category('food', 'Food'), category('rent', 'Rent')];
    if (action === 'listTransactions') return ROWS.filter((t) => t.date >= from && t.date <= to);
    if (action === 'getBalanceBefore') return { cents: 0 };
    return {};
  });
  renderData(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
  );
}

const row = (name: RegExp) => screen.findByRole('button', { name });
const entries = () => within(screen.getByRole('list', { name: 'Entries' })).getAllByRole('listitem');
const members = () => within(screen.getByRole('list', { name: 'By member' })).getAllByRole('listitem');
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));

async function drilled() {
  open();
  await userEvent.click(await row(/Food/));
}

it('lists exactly the transactions of the tapped category, oldest first', async () => {
  await drilled();
  expect(screen.getByRole('heading', { name: /Food/ })).toBeInTheDocument();
  expect(screen.getByText('March 2026 · Expense')).toBeInTheDocument();
  expect(entries()).toHaveLength(3);
  expect(entries()[0]).toHaveTextContent(/5 Mar.*Lidl.*Partner 1.*25,50/);
  expect(entries()[1]).toHaveTextContent(/6 Mar.*Aldi.*Partner 2.*100,00/);
  expect(entries()[2]).toHaveTextContent(/7 Mar.*Bakery.*Partner 1.*4,50/);
  expect(screen.getByText(/^Total/)).toHaveTextContent('130,00');
});

// jsdom has no layout, so the classes stand for what is seen: nothing cut off, long words broken.
it('shows a long note in full', async () => {
  await drilled();
  const note = within(entries()[0]).getByText('Lidl');
  expect(note).toHaveClass('break-words');
  expect(note).not.toHaveClass('truncate');
});

it('splits the total by member, largest first', async () => {
  await drilled();
  expect(screen.queryByRole('list', { name: 'By member' })).not.toBeInTheDocument();
  await click('Split by member');
  expect(screen.getByRole('button', { name: 'Split by member' })).toHaveAttribute('aria-expanded', 'true');
  expect(members()).toHaveLength(2);
  // 100,00 + 30,00 is the category total of 130,00.
  expect(members()[0]).toHaveTextContent(/Partner 2.*100,00/);
  expect(members()[1]).toHaveTextContent(/Partner 1.*30,00/);
  await click('Split by member');
  expect(screen.queryByRole('list', { name: 'By member' })).not.toBeInTheDocument();
});

it('goes back to the report, on the row that was opened', async () => {
  await drilled();
  expect(screen.getByRole('button', { name: 'Back to report' })).toHaveFocus();
  await click('Back to report');
  expect(await row(/Food/)).toHaveFocus();
  expect(screen.getByRole('heading', { name: 'March 2026' })).toBeInTheDocument();
});

it('opens from an address, and goes back to that month and tab', async () => {
  open('/report?month=2026-02&category=food');
  await waitFor(() => expect(entries()).toHaveLength(1));
  expect(entries()[0]).toHaveTextContent('February');
  await click('Back to report');
  expect(screen.getByRole('heading', { name: 'February 2026' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Expense' })).toHaveAttribute('aria-pressed', 'true');
});

it('says when the category has nothing in that month', async () => {
  open('/report?category=nothing');
  expect(await screen.findByText('No entries.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Split by member' })).not.toBeInTheDocument();
});
