// Share holdings from the trades: average buy price, with the selling fee counted once per holding.
export interface Security {
  id: string;
  name: string;
  type: 'stock' | 'etf';
  ticker: string; // '' if there is none
  currency: 'EUR' | 'USD'; // of the quote
  manualPrice: number | null; // EUR
  quote: number | null; // EUR, from Google Finance
}

export interface Trade {
  id: string;
  date: string; // YYYY-MM-DD
  securityId: string;
  kind: 'buy' | 'sell';
  quantity: number;
  price: number; // EUR for one share
  feeCents: number;
  totalCents: number; // paid or received, the fee included
  account: string;
  createdAt: string;
}

export interface SharesData {
  securities: Security[];
  trades: Trade[];
}

// What selling one account's holding is expected to cost.
export const SELL_FEE_CENTS = 99;
// Quantities have six decimals. They are added up in whole millionths, which loses nothing.
const toMillionths = (quantity: number) => Math.round(quantity * 1e6);

export interface Holding {
  security: Security;
  quantity: number;
  investedCents: number; // of what is still held
  realisedCents: number; // from sales
  price: number | null;
  typed: boolean; // the price was typed in, not quoted
  noLossPrice: number; // EUR
  valueCents: number | null;
  profitCents: number | null;
  trades: Trade[]; // newest first
}

const byTime = (a: Trade, b: Trade) =>
  a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === 'buy' ? -1 : 1) || a.createdAt.localeCompare(b.createdAt);

// One account's trades in one security.
function position(trades: Trade[]) {
  let held = 0; // in millionths
  let cost = 0;
  let realised = 0;
  for (const trade of [...trades].sort(byTime)) {
    if (trade.kind === 'buy') {
      held += toMillionths(trade.quantity);
      cost += trade.totalCents;
    } else {
      const sold = held > 0 ? (cost / held) * toMillionths(trade.quantity) : 0;
      realised += trade.totalCents - sold;
      cost -= sold;
      held -= toMillionths(trade.quantity);
    }
    if (held <= 0) {
      held = 0;
      cost = 0;
    }
  }
  return { held, cost, realised };
}

// The lowest price in whole cents at which selling loses nothing, by the sum that gives the profit.
function noLossPrice(quantity: number, neededCents: number) {
  // The allowance is for the division's own error. Where it takes off too much, one cent more covers it.
  const cents = Math.ceil(neededCents / quantity - 1e-6);
  return (Math.round(quantity * (cents / 100) * 100) < neededCents ? cents + 1 : cents) / 100;
}

// One holding for each security traded, sold out ones included. Without an account, all of them.
export function holdings({ securities, trades }: SharesData, account?: string): Holding[] {
  return securities
    .map((security) => {
      const own = trades.filter((t) => t.securityId === security.id && (account === undefined || t.account === account));
      const positions = [...new Set(own.map((t) => t.account))].map((name) => position(own.filter((t) => t.account === name)));
      const quantity = positions.reduce((sum, p) => sum + p.held, 0) / 1e6;
      const cost = positions.reduce((sum, p) => sum + p.cost, 0);
      const fees = positions.filter((p) => p.held > 0).length * SELL_FEE_CENTS;
      const price = security.quote ?? security.manualPrice;
      const investedCents = Math.round(cost);
      const valueCents = price === null ? null : Math.round(quantity * price * 100);
      return {
        security,
        quantity,
        investedCents,
        realisedCents: Math.round(positions.reduce((sum, p) => sum + p.realised, 0)),
        price,
        typed: security.quote === null && security.manualPrice !== null,
        noLossPrice: quantity > 0 ? noLossPrice(quantity, investedCents + fees) : 0,
        valueCents,
        profitCents: valueCents === null ? null : valueCents - investedCents - fees,
        trades: [...own].sort(byTime).reverse(),
      };
    })
    .filter((h) => h.trades.length > 0)
    .sort((a, b) => a.security.name.localeCompare(b.security.name));
}

// Over what is held and has a price. `unpriced` counts the holdings left out.
export function totals(all: Holding[]) {
  const held = all.filter((h) => h.quantity > 0);
  const priced = held.filter((h) => h.valueCents !== null);
  const sum = (pick: (h: Holding) => number) => priced.reduce((total, h) => total + pick(h), 0);
  const investedCents = sum((h) => h.investedCents);
  const profitCents = sum((h) => h.profitCents!);
  return {
    investedCents,
    valueCents: sum((h) => h.valueCents!),
    profitCents,
    percent: investedCents > 0 ? (profitCents / investedCents) * 100 : null,
    realisedCents: all.reduce((total, h) => total + h.realisedCents, 0),
    unpriced: held.length - priced.length,
  };
}

// What a trade comes to if no total is typed.
export const tradeTotal = (kind: Trade['kind'], quantity: number, price: number, feeCents: number) =>
  Math.round(quantity * price * 100) + (kind === 'buy' ? feeCents : -feeCents);

// The quantity a broker shows for an amount, such as a monthly savings purchase.
export const quantityFor = (totalCents: number, price: number) => Math.round((totalCents / 100 / price) * 1000) / 1000;

// A number in the app's format, with up to six decimals: 0,689 or 1.234,5. Null if it is not one.
export function parseNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!/^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,6})?$/.test(trimmed)) return null;
  return Number(trimmed.replace(/\./g, '').replace(',', '.'));
}

const numbers = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 6 });
const prices = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
export const formatNumber = (value: number) => numbers.format(value);
export const formatPrice = (value: number) => `${prices.format(value)} €`;
