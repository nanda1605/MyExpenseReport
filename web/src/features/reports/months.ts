import { categoryByMonth, monthlySeries } from '../../domain/reports';
import type { Transaction } from '../../domain/transaction';

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface Month {
  year: number;
  index: number; // 0 for January
  label: string;
}

// The months from one YYYY-MM-DD to another. The year is named only if there are several.
export function monthsBetween(from: string, to: string): Month[] {
  const position = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
  const several = from.slice(0, 4) !== to.slice(0, 4);
  return Array.from({ length: position(to) - position(from) + 1 }, (_, i) => {
    const at = position(from) + i;
    const year = Math.floor(at / 12);
    const index = at % 12;
    return { year, index, label: several ? `${MONTHS[index]} ${year}` : MONTHS[index] };
  });
}

function byYear<T>(compute: (year: number) => T) {
  const known = new Map<number, T>();
  return (year: number) => {
    if (!known.has(year)) known.set(year, compute(year));
    return known.get(year)!;
  };
}

export function incomeAndExpense(transactions: Transaction[], months: Month[]) {
  const series = byYear((year) => monthlySeries(transactions, year));
  return months.map(({ year, index, label }) => {
    const { income, expense } = series(year)[index];
    return { label, income, expense };
  });
}

export function trendOf(transactions: Transaction[], months: Month[], type: Transaction['type'], category: string) {
  const table = byYear((year) => categoryByMonth(transactions, year, type));
  return months.map(({ year, index, label }) => ({ label, cents: table(year).get(category)?.[index] ?? 0 }));
}
