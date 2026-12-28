// Calendar computations (task 2.8). Pure: the screen (2.9) passes in the loaded transactions.
import { formatLocalDate } from '../lib/dates';
import type { Transaction } from './transaction';

export interface CalendarDay {
  date: string; // local YYYY-MM-DD
  inMonth: boolean;
}

/** Whole Monday-to-Sunday weeks covering the month. Monday is the only supported week start. */
export function monthGrid(yyyyMm: string, weekStart: 1): CalendarDay[][] {
  const [year, month] = yyyyMm.split('-').map(Number);
  const first = new Date(year, month - 1, 1);
  const lead = (first.getDay() - weekStart + 7) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();

  return Array.from({ length: Math.ceil((lead + daysInMonth) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      // Date rolls days outside 1..daysInMonth over into the neighbouring month.
      const day = new Date(year, month - 1, 1 - lead + week * 7 + weekday);
      return { date: formatLocalDate(day), inMonth: day.getMonth() === month - 1 };
    }),
  );
}

/** Expense and income cents per date. Dates without a live transaction have no entry. */
export function dailyTotals(txs: Transaction[]): Map<string, { expense: number; income: number }> {
  const totals = new Map<string, { expense: number; income: number }>();
  for (const tx of txs) {
    if (tx.deleted) continue;
    const day = totals.get(tx.date) ?? { expense: 0, income: 0 };
    day[tx.type] += tx.amountCents;
    totals.set(tx.date, day);
  }
  return totals;
}

/** Summary bar figures. `txs` must hold only the period's transactions, not the whole grid's. */
export function periodSummary(
  txs: Transaction[],
  previousBalanceCents: number,
): { income: number; expense: number; total: number; previousBalance: number; balance: number } {
  let income = 0;
  let expense = 0;
  for (const day of dailyTotals(txs).values()) {
    income += day.income;
    expense += day.expense;
  }
  const total = income - expense;
  return { income, expense, total, previousBalance: previousBalanceCents, balance: previousBalanceCents + total };
}
