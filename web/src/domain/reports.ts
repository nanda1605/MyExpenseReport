// Report aggregations (task 3.1). Pure, in integer cents, so a year equals the sum of its months.
import type { Transaction } from './transaction';

export interface CategoryShare {
  category: string; // Category.id
  totalCents: number;
  percent: number; // whole number; positive totals share 100, a negative total has 0
}

type Type = Transaction['type'];

const live = (txs: Transaction[], type: Type) => txs.filter((tx) => !tx.deleted && tx.type === type);

// 0 to 11 for a date in `year`, otherwise null (also for a month typed by hand that does not exist).
function monthIndex(date: string, year: number): number | null {
  if (!date.startsWith(`${year}-`)) return null;
  const month = Number(date.slice(5, 7));
  return month >= 1 && month <= 12 ? month - 1 : null;
}

function totalsBy(txs: Transaction[], key: (tx: Transaction) => string): Map<string, number> {
  const totals = new Map<string, number>();
  for (const tx of txs) totals.set(key(tx), (totals.get(key(tx)) ?? 0) + tx.amountCents);
  return totals;
}

/**
 * Totals per category, largest first. `txs` must hold only the period being reported. A negative
 * total (typed into the Sheet by hand) is kept, so the totals agree with the monthly ones.
 */
export function byCategory(txs: Transaction[], type: Type): CategoryShare[] {
  const totals = [...totalsBy(live(txs, type), (tx) => tx.category)]
    .filter(([, totalCents]) => totalCents !== 0)
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
  // A share of a whole only makes sense for positive totals.
  const grand = totals.reduce((sum, [, totalCents]) => sum + Math.max(totalCents, 0), 0);

  const shares = totals.map(([category, totalCents]) => {
    const scaled = totalCents > 0 ? totalCents * 100 : 0;
    return {
      category,
      totalCents,
      percent: grand === 0 ? 0 : Math.floor(scaled / grand),
      remainder: grand === 0 ? 0 : scaled % grand,
    };
  });
  // Largest remainder: the points lost by rounding down go to the shares that lost the most.
  const spare = grand === 0 ? 0 : 100 - shares.reduce((sum, s) => sum + s.percent, 0);
  [...shares]
    .sort((a, b) => b.remainder - a.remainder)
    .slice(0, spare)
    .forEach((s) => (s.percent += 1));

  return shares.map(({ category, totalCents, percent }) => ({ category, totalCents, percent }));
}

/** Twelve entries, January first. */
export function monthlySeries(txs: Transaction[], year: number): { month: number; income: number; expense: number }[] {
  const series = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, income: 0, expense: 0 }));
  for (const type of ['income', 'expense'] as const) {
    for (const tx of live(txs, type)) {
      const i = monthIndex(tx.date, year);
      if (i !== null) series[i][type] += tx.amountCents;
    }
  }
  return series;
}

/** Twelve totals per category id, January first. */
export function categoryByMonth(txs: Transaction[], year: number, type: Type): Map<string, number[]> {
  const table = new Map<string, number[]>();
  for (const tx of live(txs, type)) {
    const i = monthIndex(tx.date, year);
    if (i === null) continue;
    const values = table.get(tx.category) ?? Array<number>(12).fill(0);
    values[i] += tx.amountCents;
    table.set(tx.category, values);
  }
  return table;
}

/** Totals per member email, for one category id if given. */
export function memberSplit(txs: Transaction[], type: Type, category?: string): Map<string, number> {
  const chosen = live(txs, type).filter((tx) => category === undefined || tx.category === category);
  return totalsBy(chosen, (tx) => tx.createdBy);
}
