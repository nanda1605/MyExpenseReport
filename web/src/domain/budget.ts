// What is spent against each budget in a month. Pure.
import type { Transaction } from './transaction';
import type { Budget } from './types';

export interface BudgetProgress {
  category: string; // Category.id
  spentCents: number;
  budgetCents: number;
  ratio: number; // spent by budget; above 1 when over
  over: boolean;
}

// The budget of the month counts, or else the default. 0 is no budget, so it can also lift the
// default for one month.
export function budgetProgress(txs: Transaction[], budgets: Budget[], yyyyMm: string): BudgetProgress[] {
  const cents = new Map<string, number>();
  for (const month of ['default', yyyyMm]) {
    for (const budget of budgets) if (budget.month === month) cents.set(budget.category, budget.amountCents);
  }

  const spent = new Map<string, number>();
  for (const t of txs) {
    if (t.deleted || t.type !== 'expense' || !t.date.startsWith(`${yyyyMm}-`)) continue;
    spent.set(t.category, (spent.get(t.category) ?? 0) + t.amountCents);
  }

  return [...cents]
    .filter(([, budgetCents]) => budgetCents > 0)
    .map(([category, budgetCents]) => {
      const spentCents = spent.get(category) ?? 0;
      return { category, spentCents, budgetCents, ratio: spentCents / budgetCents, over: spentCents > budgetCents };
    });
}
