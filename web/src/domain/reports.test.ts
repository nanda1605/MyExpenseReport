import { byCategory, categoryByMonth, memberSplit, monthlySeries } from './reports';
import type { Transaction } from './transaction';

function tx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'id',
    date: '2026-03-10',
    type: 'expense',
    amountCents: 100,
    category: 'food',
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

// A small seeded generator, so a failure can be repeated.
function random(seed: number) {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

function generated(seed: number, count: number): Transaction[] {
  const next = random(seed);
  const pick = <T>(items: T[]) => items[Math.floor(next() * items.length)];
  return Array.from({ length: count }, () =>
    tx({
      date: `${pick([2025, 2026, 2027])}-${String(1 + Math.floor(next() * 12)).padStart(2, '0')}-${String(1 + Math.floor(next() * 28)).padStart(2, '0')}`,
      type: pick(['expense', 'income'] as const),
      amountCents: 1 + Math.floor(next() * 500_000),
      category: pick(['food', 'rent', 'fuel', 'salary', 'gift']),
      createdBy: pick(['a@example.com', 'b@example.com']),
      deleted: next() < 0.1,
    }),
  );
}

const sum = (values: Iterable<number>) => [...values].reduce((a, b) => a + b, 0);
const expected = (txs: Transaction[], type: string, year: number) =>
  sum(txs.filter((t) => !t.deleted && t.type === type && t.date.startsWith(`${year}-`)).map((t) => t.amountCents));
const inYear = (txs: Transaction[], year: number) => txs.filter((t) => t.date.startsWith(`${year}-`));

describe('byCategory', () => {
  it('totals each category of the type, largest first, without deleted rows', () => {
    const shares = byCategory(
      [
        tx({ amountCents: 100 }),
        tx({ amountCents: 200 }),
        tx({ category: 'rent', amountCents: 700 }),
        tx({ category: 'fuel', amountCents: 900, deleted: true }),
        tx({ category: 'salary', type: 'income', amountCents: 5000 }),
      ],
      'expense',
    );

    expect(shares).toEqual([
      { category: 'rent', totalCents: 700, percent: 70 },
      { category: 'food', totalCents: 300, percent: 30 },
    ]);
  });

  it('rounds by largest remainder, so the percentages add up to 100', () => {
    const thirds = byCategory([tx({ category: 'a' }), tx({ category: 'b' }), tx({ category: 'c' })], 'expense');
    expect(thirds.map((s) => s.percent)).toEqual([34, 33, 33]);

    // Exact shares 45.5, 36.9, 17.6: the two largest remainders get the spare points.
    const uneven = byCategory(
      [tx({ category: 'a', amountCents: 455 }), tx({ category: 'b', amountCents: 369 }), tx({ category: 'c', amountCents: 176 })],
      'expense',
    );
    expect(uneven.map((s) => s.percent)).toEqual([45, 37, 18]);
  });

  it('adds up to exactly 100 for any data', () => {
    for (let seed = 1; seed <= 50; seed++) {
      expect(sum(byCategory(generated(seed, 40), 'expense').map((s) => s.percent))).toBe(100);
    }
  });

  it.each([
    ['no transactions', []],
    ['only the other type', [tx({ type: 'income' })]],
    ['only deleted rows', [tx({ deleted: true })]],
    ['only zero amounts', [tx({ amountCents: 0 })]],
  ])('is empty for %s', (_, txs) => {
    expect(byCategory(txs, 'expense')).toEqual([]);
  });
});

// The app saves only positive amounts, but a negative one can be typed into the Sheet. It counts
// here as it does in the calendar and the balance.
describe('a negative amount typed into the Sheet', () => {
  const txs = [tx({ amountCents: 10_000 }), tx({ category: 'refund', amountCents: -2_000 })];

  it('gives the same total by category, by month and by category and month', () => {
    expect(sum(byCategory(txs, 'expense').map((s) => s.totalCents))).toBe(8_000);
    expect(sum(monthlySeries(txs, 2026).map((m) => m.expense))).toBe(8_000);
    expect(sum([...categoryByMonth(txs, 2026, 'expense').values()].flat())).toBe(8_000);
  });

  it('lists the negative category last with no share, the others still adding up to 100', () => {
    expect(byCategory(txs, 'expense')).toEqual([
      { category: 'food', totalCents: 10_000, percent: 100 },
      { category: 'refund', totalCents: -2_000, percent: 0 },
    ]);
  });

  it('has no share at all when nothing is positive', () => {
    expect(byCategory([tx({ amountCents: -5 })], 'expense')).toEqual([{ category: 'food', totalCents: -5, percent: 0 }]);
  });
});

describe('monthlySeries', () => {
  it('has twelve months of the year, with zeros where nothing happened', () => {
    const series = monthlySeries(
      [tx(), tx({ type: 'income', amountCents: 50 }), tx({ date: '2026-12-31', amountCents: 7 }), tx({ date: '2025-03-10' })],
      2026,
    );

    expect(series).toHaveLength(12);
    expect(series.map((m) => m.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(series[2]).toEqual({ month: 3, income: 50, expense: 100 });
    expect(series[11]).toEqual({ month: 12, income: 0, expense: 7 });
    expect(sum(series.map((m) => m.expense))).toBe(107);
  });

  it('[US-3] its months add up to the total of the year', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const txs = generated(seed, 300);
      const series = monthlySeries(txs, 2026);
      expect(sum(series.map((m) => m.expense))).toBe(expected(txs, 'expense', 2026));
      expect(sum(series.map((m) => m.income))).toBe(expected(txs, 'income', 2026));
    }
  });

  it('ignores a month that does not exist, typed into the Sheet by hand', () => {
    expect(sum(monthlySeries([tx({ date: '2026-13-01' }), tx({ date: '2026-00-01' })], 2026).map((m) => m.expense))).toBe(0);
  });
});

describe('categoryByMonth', () => {
  it('gives each category twelve values', () => {
    const table = categoryByMonth([tx(), tx({ date: '2026-01-05', amountCents: 5 }), tx({ date: '2025-01-05' })], 2026, 'expense');

    expect([...table]).toEqual([['food', [5, 0, 100, 0, 0, 0, 0, 0, 0, 0, 0, 0]]]);
  });

  it('[US-3] agrees with byCategory and monthlySeries for both types', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const txs = generated(seed, 300);
      for (const type of ['expense', 'income'] as const) {
        const table = categoryByMonth(txs, 2026, type);
        const shares = byCategory(inYear(txs, 2026), type);

        expect(table.size).toBe(shares.length);
        for (const share of shares) expect(sum(table.get(share.category)!)).toBe(share.totalCents);
        monthlySeries(txs, 2026).forEach((month, i) => {
          expect(sum([...table.values()].map((values) => values[i]))).toBe(month[type]);
        });
      }
    }
  });
});

describe('memberSplit', () => {
  const txs = [
    tx(),
    tx({ createdBy: 'b@example.com', amountCents: 40 }),
    tx({ createdBy: 'b@example.com', category: 'rent', amountCents: 2 }),
    tx({ type: 'income', amountCents: 9 }),
    tx({ deleted: true }),
  ];

  it('totals the type per member, optionally for one category', () => {
    expect([...memberSplit(txs, 'expense')]).toEqual([['a@example.com', 100], ['b@example.com', 42]]);
    expect([...memberSplit(txs, 'expense', 'rent')]).toEqual([['b@example.com', 2]]);
    expect([...memberSplit(txs, 'expense', 'nope')]).toEqual([]);
  });
});

describe('sums of many amounts', () => {
  it('[US-3] does not drift over 1000 random cent amounts', () => {
    const next = random(7);
    const amounts = Array.from({ length: 1000 }, () => 1 + Math.floor(next() * 99_999));
    const txs = amounts.map((amountCents) => tx({ amountCents }));

    expect(byCategory(txs, 'expense')[0].totalCents).toBe(sum(amounts));
    expect(monthlySeries(txs, 2026)[2].expense).toBe(sum(amounts));
  });
});
