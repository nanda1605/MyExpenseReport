import { holdings, parseNumber, quantityFor, type Security, totals, type Trade, tradeTotal } from './shares';

const security = (change: Partial<Security> = {}): Security => ({
  id: 'etf', name: 'Sample ETF', type: 'etf', ticker: 'AMS:TEST', currency: 'EUR', manualPrice: null, quote: 25, ...change,
});
const trade = (change: Partial<Trade> = {}): Trade => ({
  id: Math.random().toString(), date: '2026-03-01', securityId: 'etf', kind: 'buy', quantity: 10, price: 20,
  feeCents: 99, totalCents: 20099, account: 'Partner 1', createdAt: '2026-03-01T10:00:00.000Z', ...change,
});
const sale = (change: Partial<Trade> = {}) =>
  trade({ date: '2026-04-01', kind: 'sell', quantity: 4, price: 30, totalCents: 11901, ...change });
const one = (trades: Trade[], change: Partial<Security> = {}, account?: string) =>
  holdings({ securities: [security(change)], trades }, account)[0];

it('takes the selling fee off once, and gives the price without loss', () => {
  expect(one([trade()])).toMatchObject({ quantity: 10, investedCents: 20099, valueCents: 25000, profitCents: 4802, noLossPrice: 20.2 });
});

it('sells at the average buy price', () => {
  const more = trade({ date: '2026-03-02', price: 30, totalCents: 30099 });
  // Average of 20 shares: 25,099.
  expect(one([trade(), more, sale()])).toMatchObject({ quantity: 16, investedCents: 40158, realisedCents: 1861 });
});

it('starts again after a full sale', () => {
  const held = one([trade(), sale({ quantity: 10 }), trade({ date: '2026-05-01', quantity: 1, totalCents: 2199 })]);
  expect(held).toMatchObject({ quantity: 1, investedCents: 2199 });
});

it('adds fractions without leftovers', () => {
  const monthly = [0.689, 0.669, 0.658].map((quantity) => trade({ quantity, totalCents: 7000 }));
  expect(one(monthly)).toMatchObject({ quantity: 2.016, investedCents: 21000 });
  expect(one([...monthly, sale({ quantity: 2.016 })])).toMatchObject({ quantity: 0, investedCents: 0 });
});

it('keeps accounts apart, with a selling fee for each', () => {
  const both = [trade(), trade({ account: 'Partner 2' })];
  expect(one(both)).toMatchObject({ quantity: 20, profitCents: 50000 - 40198 - 198 });
  expect(one(both, {}, 'Partner 2')).toMatchObject({ quantity: 10, profitCents: 4802 });
});

it('uses the typed price only without a quote', () => {
  expect(one([trade()], { manualPrice: 1 })).toMatchObject({ price: 25, typed: false });
  expect(one([trade()], { quote: null, manualPrice: 22 })).toMatchObject({ price: 22, typed: true });
});

it('leaves a share without a price out of the totals, never as zero', () => {
  const all = holdings({
    securities: [security(), security({ id: 'gold', name: 'Gold', quote: null })],
    trades: [trade(), trade({ securityId: 'gold' })],
  });
  expect(all[0]).toMatchObject({ valueCents: null, profitCents: null });
  expect(totals(all)).toMatchObject({ investedCents: 20099, valueCents: 25000, profitCents: 4802, unpriced: 1 });
});

it('works out a total or a quantity', () => {
  expect(tradeTotal('buy', 3, 65.3, 99)).toBe(19689);
  expect(tradeTotal('sell', 3, 65.3, 99)).toBe(19491);
  expect(quantityFor(7000, 101.57)).toBe(0.689);
  expect(quantityFor(10000, 569.72)).toBe(0.176);
});

it.each([['0,689', 0.689], ['1.234,5', 1234.5], ['12', 12], ['101.57', null], ['-1', null], ['', null]])('reads %s', (text, value) => {
  expect(parseNumber(text)).toBe(value);
});

it('keeps a holding of one millionth, and its cost', () => {
  const left = one([trade({ quantity: 0.001001, totalCents: 1001 }), sale({ quantity: 0.001, totalCents: 1000 })]);
  expect(left).toMatchObject({ quantity: 0.000001, investedCents: 1 });
});

it('rounds the price without loss up, so that selling at it loses nothing', () => {
  const bought = [trade({ quantity: 3, totalCents: 3001 })];
  const { noLossPrice } = one(bought);
  expect(noLossPrice).toBe(10.34);
  expect(one(bought, { quote: noLossPrice }).profitCents).toBeGreaterThanOrEqual(0);
});

it('covers a shortfall far below a cent a share', () => {
  const bought = [trade({ quantity: 1_000_000, totalCents: 999902 })];
  const { noLossPrice } = one(bought);
  expect(noLossPrice).toBe(0.02);
  expect(one(bought, { quote: noLossPrice }).profitCents).toBeGreaterThanOrEqual(0);
});
