import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../app/routes';
import type { SharesData } from '../../domain/shares';
import { dataFakes, renderData } from '../../test/renderData';

const security = { type: 'etf', ticker: 'AMS:TEST', currency: 'EUR', manualPrice: null } as const;
const buy = { date: '2026-03-01', kind: 'buy', quantity: 10, price: 20, feeCents: 99, totalCents: 20099, account: 'Partner 1', createdAt: '2026-03-01T10:00:00.000Z' } as const;
const DATA: SharesData = {
  securities: [
    { ...security, id: 'up', name: 'Rising ETF', quote: 25 },
    { ...security, id: 'down', name: 'Falling ETF', quote: 15 },
  ],
  trades: [
    { ...buy, id: 't1', securityId: 'up' },
    { ...buy, id: 't2', securityId: 'down' },
  ],
};

function open(path: string) {
  const fakes = dataFakes((action) => (action === 'listShares' ? DATA : []));
  renderData(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
    fakes,
  );
  return fakes;
}

const saved = (fakes: ReturnType<typeof dataFakes>) => fakes.call.mock.calls.find(([action]) => action === 'saveTrade')?.[1];

it('opens Shares on the portfolio, and shows the details of a share on tap', async () => {
  open('/');
  await userEvent.click(await screen.findByRole('link', { name: 'Shares' }));
  const row = await screen.findByRole('button', { name: /Rising ETF/ });
  expect(row).toHaveTextContent('+48,02');
  expect(screen.getByRole('button', { name: /Falling ETF/ })).toHaveTextContent('-51,98');
  expect(screen.queryByText('No-loss price')).not.toBeInTheDocument();
  await userEvent.click(row);
  expect(screen.getByText('No-loss price')).toBeInTheDocument();
  expect(within(screen.getByRole('list', { name: 'Trades of Rising ETF' })).getAllByRole('listitem')).toHaveLength(1);
});

it('saves a savings purchase with the amount debited as its total', async () => {
  const fakes = open('/shares/input');
  await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Share' }), 'up');
  await userEvent.type(screen.getByRole('textbox', { name: 'Price per share (€)' }), '101,57');
  await userEvent.type(screen.getByRole('textbox', { name: 'Total paid (€)' }), '70');
  expect(screen.getByRole('textbox', { name: 'Quantity' })).toHaveValue('0,689');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(saved(fakes)).toMatchObject({ securityId: 'up', kind: 'buy', quantity: 0.689, price: 101.57, totalCents: 7000, feeCents: 99, account: 'Partner 1' }));
});

it('works out the total from quantity, price and fee', async () => {
  open('/shares/input?share=up');
  await userEvent.type(await screen.findByRole('textbox', { name: 'Quantity' }), '3');
  await userEvent.type(screen.getByRole('textbox', { name: 'Price per share (€)' }), '65,30');
  expect(screen.getByRole('textbox', { name: 'Total paid (€)' })).toHaveValue('196,89');
});

it.each([
  ['Quantity', '3', 'Total paid (€)', '70', '0,689'],
  ['Total paid (€)', '70', 'Quantity', '3', '305,70'],
])('works %s out again after it is cleared', async (first, typed, second, then, result) => {
  open('/shares/input?share=up');
  await userEvent.type(await screen.findByRole('textbox', { name: 'Price per share (€)' }), '101,57');
  await userEvent.type(screen.getByRole('textbox', { name: first }), typed);
  await userEvent.clear(screen.getByRole('textbox', { name: first }));
  await userEvent.type(screen.getByRole('textbox', { name: second }), then);
  expect(screen.getByRole('textbox', { name: first })).toHaveValue(result);
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
});

it('sends the old Budget address to the new one', async () => {
  open('/budget');
  expect(await screen.findByRole('heading', { name: 'Budget' })).toBeInTheDocument();
});
