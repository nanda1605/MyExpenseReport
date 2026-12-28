import { dailyTotals, monthGrid, periodSummary } from './calendar';
import type { Transaction } from './transaction';

function tx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'id',
    date: '2026-03-10',
    type: 'expense',
    amountCents: 100,
    category: 'cat',
    note: '',
    source: 'manual',
    createdBy: 'a@example.com',
    createdByName: 'A',
    updatedBy: 'a@example.com',
    hash: 'h',
    createdAt: '2026-03-10T10:00:00.000Z',
    updatedAt: '2026-03-10T10:00:00.000Z',
    deleted: false,
    ...overrides,
  };
}

const dates = (grid: ReturnType<typeof monthGrid>) => grid.flat().map((d) => d.date);

describe('monthGrid', () => {
  it('covers leap February 2028 in whole Monday-to-Sunday weeks', () => {
    const grid = monthGrid('2028-02', 1);

    expect(grid).toHaveLength(5);
    expect(grid.every((week) => week.length === 7)).toBe(true);
    expect(dates(grid)[0]).toBe('2028-01-31');
    expect(dates(grid).at(-1)).toBe('2028-03-05');
    expect(grid.flat().filter((d) => d.inMonth)).toHaveLength(29);
  });

  it('marks the days of the neighbouring months as outside the month', () => {
    const [firstWeek] = monthGrid('2028-02', 1);

    expect(firstWeek[0]).toEqual({ date: '2028-01-31', inMonth: false });
    expect(firstWeek[1]).toEqual({ date: '2028-02-01', inMonth: true });
  });

  it('adds no padding week when the month starts on Monday and ends on Sunday', () => {
    const grid = monthGrid('2027-02', 1);

    expect(grid).toHaveLength(4);
    expect(grid.flat().every((d) => d.inMonth)).toBe(true);
  });

  it('uses six weeks when the month needs them', () => {
    // 1 August 2026 is a Saturday, so 31 days spill into a sixth week.
    const grid = monthGrid('2026-08', 1);

    expect(grid).toHaveLength(6);
    expect(dates(grid)[0]).toBe('2026-07-27');
    expect(dates(grid).at(-1)).toBe('2026-09-06');
  });

  it('lists consecutive days across the clock changes and a year end', () => {
    // Date-only strings parse as UTC, where every day is exactly 24 hours apart.
    for (const month of ['2026-03', '2026-10', '2026-12']) {
      const times = dates(monthGrid(month, 1)).map((date) => Date.parse(date));
      expect(times.slice(1).map((time, i) => time - times[i])).toEqual(Array(times.length - 1).fill(86_400_000));
    }
    expect(dates(monthGrid('2026-12', 1)).at(-1)).toBe('2027-01-03');
  });
});

describe('dailyTotals', () => {
  it('adds up expense and income separately for each day', () => {
    const totals = dailyTotals([
      tx({ amountCents: 1234 }),
      tx({ amountCents: 1 }),
      tx({ type: 'income', amountCents: 500 }),
      tx({ date: '2026-03-11', type: 'income', amountCents: 70 }),
    ]);

    expect([...totals]).toEqual([
      ['2026-03-10', { expense: 1235, income: 500 }],
      ['2026-03-11', { expense: 0, income: 70 }],
    ]);
  });

  it('leaves out deleted transactions, including a day that has only deleted ones', () => {
    const totals = dailyTotals([tx(), tx({ deleted: true }), tx({ date: '2026-03-12', deleted: true })]);

    expect([...totals]).toEqual([['2026-03-10', { expense: 100, income: 0 }]]);
  });
});

describe('periodSummary', () => {
  it('derives total and balance from the period and the previous balance', () => {
    const summary = periodSummary(
      [tx({ type: 'income', amountCents: 200_000 }), tx({ amountCents: 75_025 }), tx({ amountCents: 999, deleted: true })],
      -5_000,
    );

    expect(summary).toEqual({
      income: 200_000,
      expense: 75_025,
      total: 124_975,
      previousBalance: -5_000,
      balance: 119_975,
    });
  });

  it('keeps the previous balance when the period is empty', () => {
    expect(periodSummary([], 4_200)).toEqual({ income: 0, expense: 0, total: 0, previousBalance: 4_200, balance: 4_200 });
  });
});
