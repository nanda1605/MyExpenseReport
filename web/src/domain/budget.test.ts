import { tx } from '../test/data';
import { budgetProgress } from './budget';
import type { Budget } from './types';

const budget = (category: string, amountCents: number, month = 'default'): Budget => ({ category, month, amountCents });
const spent = (category: string, amountCents: number, change = {}) => tx({ id: `${category}-${amountCents}`, category, amountCents, ...change });

it('adds up the expenses of the month against each budget', () => {
  const rows = [
    spent('food', 1000),
    spent('food', 500),
    spent('food', 700, { date: '2026-02-28' }),
    spent('food', 800, { deleted: true }),
    spent('food', 900, { type: 'income' }),
    spent('rent', 100),
  ];
  expect(budgetProgress(rows, [budget('food', 2000)], '2026-03')).toEqual([
    { category: 'food', spentCents: 1500, budgetCents: 2000, ratio: 0.75, over: false },
  ]);
});

it('takes the budget of the month over the default, in that month only', () => {
  const budgets = [budget('food', 2000), budget('food', 3000, '2026-03')];
  expect(budgetProgress([], budgets, '2026-03')[0].budgetCents).toBe(3000);
  expect(budgetProgress([], budgets, '2026-04')[0].budgetCents).toBe(2000);
});

it('is over only when more than the budget is spent', () => {
  expect(budgetProgress([spent('food', 2000)], [budget('food', 2000)], '2026-03')[0].over).toBe(false);
  expect(budgetProgress([spent('food', 2001)], [budget('food', 2000)], '2026-03')[0].over).toBe(true);
});

it('counts 0 as no budget, also as a month over a default', () => {
  const budgets = [budget('food', 2000), budget('food', 0, '2026-03'), budget('rent', 0)];
  expect(budgetProgress([], budgets, '2026-03')).toEqual([]);
});
