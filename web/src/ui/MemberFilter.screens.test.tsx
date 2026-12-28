import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../app/routes';
import { tx } from '../test/data';
import { dataFakes, renderData } from '../test/renderData';

vi.mock('../features/reports/DonutChart', () => ({
  default: ({ slices }: { slices: { cents: number }[] }) => <p data-testid="donut">{slices.map((s) => s.cents).join(' ')}</p>,
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 2, 10, 12));
});
afterEach(() => vi.useRealTimers());

const theirs = { createdBy: 'partner@example.com', createdByName: 'Partner 2' };
const ROWS = [
  tx({ id: 'tx-00000001', date: '2026-03-05', amountCents: 1000, category: 'rent', note: 'Mine' }),
  tx({ id: 'tx-00000002', date: '2026-03-05', amountCents: 2500, category: 'rent', note: 'Theirs', ...theirs }),
  tx({ id: 'tx-00000003', date: '2026-03-06', type: 'income', amountCents: 9000, category: 'pay', note: 'Wage', ...theirs }),
];

function open(path: string) {
  const fakes = dataFakes((action) => {
    if (action === 'listTransactions') return ROWS;
    if (action === 'getBalanceBefore') return { cents: 100000 };
    if (action === 'listUsers') return [{ email: 'partner@example.com', displayName: 'Partner 2', color: '#1d4ed8' }];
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
const bar = () => screen.getByRole('group', { name: 'Member' });
const choose = (name: string) => userEvent.click(within(bar()).getByRole('button', { name }));
const detail = () => screen.getByRole('region', { name: /5 March/ });
const balanceLabels = () => ['Previous balance', 'Balance'].map((label) => screen.queryByText(label, { selector: 'dt' }));

describe('calendar', () => {
  async function loaded(path = '/calendar?month=2026-03&day=2026-03-05', expense = '35,00') {
    open(path);
    await waitFor(() => expect(figure('Expense')).toHaveTextContent(expense));
  }

  it('says who entered each entry', async () => {
    await loaded();
    expect(await within(detail()).findByText('Partner 2')).toBeInTheDocument();
    expect(within(detail()).getByText('Partner 1')).toBeInTheDocument();
  });

  it('applies the member to the totals, the days and the day list', async () => {
    await loaded();
    expect(within(bar()).getByRole('button', { name: 'Everyone' })).toHaveAttribute('aria-pressed', 'true');

    await choose('Me');
    expect(figure('Expense')).toHaveTextContent('10,00');
    expect(figure('Income')).toHaveTextContent('0,00');
    expect(figure('Total')).toHaveTextContent('-10,00');
    expect(screen.getByRole('button', { name: / 6 March / })).not.toHaveTextContent('90,00');
    expect(within(detail()).getByText('Mine')).toBeInTheDocument();
    expect(within(detail()).queryByText('Theirs')).not.toBeInTheDocument();

    await choose('Partner');
    expect(figure('Expense')).toHaveTextContent('25,00');
    expect(figure('Income')).toHaveTextContent('90,00');
    expect(within(detail()).queryByText('Mine')).not.toBeInTheDocument();
  });

  it('shows the family balances only for everyone', async () => {
    await loaded();
    await choose('Me');
    expect(balanceLabels()).toEqual([null, null]);
    await choose('Everyone');
    expect(figure('Previous balance')).toHaveTextContent('1.000,00');
    expect(figure('Balance')).toBeInTheDocument();
  });

  it('keeps the member through another day and another month', async () => {
    await loaded('/calendar?month=2026-03&day=2026-03-05&member=partner', '25,00');
    await userEvent.click(screen.getByRole('button', { name: / 6 March / }));
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(within(bar()).getByRole('button', { name: 'Partner' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('monthly report', () => {
  it('applies the member, without the family balances, and keeps it between tabs and months', async () => {
    open('/report?month=2026-03');
    await waitFor(() => expect(figure('Expense')).toHaveTextContent('35,00'));
    await choose('Partner');
    expect(figure('Expense')).toHaveTextContent('25,00');
    expect(figure('Net')).toHaveTextContent('65,00');
    expect(balanceLabels()).toEqual([null, null]);
    expect(await screen.findByTestId('donut')).toHaveTextContent('2500');
    expect(within(screen.getByRole('list', { name: 'By category' })).getAllByRole('listitem')).toHaveLength(1);

    await userEvent.click(screen.getByRole('button', { name: 'Income' }));
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(within(bar()).getByRole('button', { name: 'Partner' })).toHaveAttribute('aria-pressed', 'true');
  });
});

it('applies the member to an opened category, and keeps it on the way back', async () => {
  open('/report?month=2026-03&member=partner');
  await userEvent.click(await screen.findByRole('button', { name: /Unknown category/ }));
  const entries = await screen.findByRole('list', { name: 'Entries' });
  expect(entries).toHaveTextContent('Theirs');
  expect(entries).not.toHaveTextContent('Mine');
  expect(screen.getByText('Total: 25,00 €', { normalizer: (text) => text.replace(/\s/g, ' ') })).toBeInTheDocument();
  expect(screen.getByText('March 2026 · Expense · Partner')).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Back to report' }));
  expect(within(bar()).getByRole('button', { name: 'Partner' })).toHaveAttribute('aria-pressed', 'true');
});
