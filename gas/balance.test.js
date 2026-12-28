const { Balance } = require('./balance.js');
const { Sheets } = require('./sheets.js');
const { Router } = require('./router.js');
const { lockedRepo, thrownCode } = require('./test/memoryRepo.js');

const tx = (overrides) => ({ id: 'id', date: '2026-02-10', type: 'expense', amountCents: 100, deleted: false, ...overrides });

function setup(rows = [], openingBalanceCents = 0) {
  const world = lockedRepo();
  world.seed('Settings', [{ currency: 'EUR', openingBalanceCents }]);
  world.seed('Transactions', rows);
  return { ...world, handlers: Balance.makeBalanceHandlers({ repo: world.repo, mapping: Sheets, errors: Router.errors }) };
}

const before = (handlers, date = '2026-03-01') => handlers.getBalanceBefore({ date }).cents;

describe('getBalanceBefore', () => {
  it('is the opening balance plus income minus expense dated before the date', () => {
    const { handlers } = setup(
      [
        tx({ type: 'income', amountCents: 200000 }),
        tx({ amountCents: 75025 }),
        tx({ date: '2026-02-28', amountCents: 1 }),
        tx({ date: '2026-03-01', amountCents: 999 }), // on the date: not included
        tx({ date: '2026-03-02', type: 'income', amountCents: 999 }),
      ],
      5000,
    );
    expect(before(handlers)).toBe(5000 + 200000 - 75025 - 1);
  });

  it('ignores deleted rows', () => {
    expect(before(setup([tx({ deleted: true })], 300).handlers)).toBe(300);
  });

  it('adds cents exactly', () => {
    const rows = Array.from({ length: 1000 }, (_, i) => tx({ type: 'income', amountCents: i % 2 ? 10 : 20 }));
    expect(before(setup(rows).handlers)).toBe(15000);
  });

  // Rows the transaction list would never show must not move the balance either.
  it.each([
    ['a blank date', { date: '' }],
    ['a date typed as 01.02.2026', { date: '01.02.2026' }],
    ['an unknown type', { type: 'Expense' }],
    ['no amount', { amountCents: null }],
  ])('ignores a row with %s', (_, overrides) => {
    expect(before(setup([tx(overrides)], 300).handlers)).toBe(300);
  });

  it('counts an opening balance of 0 when the Settings tab is empty', () => {
    const world = lockedRepo();
    const handlers = Balance.makeBalanceHandlers({ repo: world.repo, mapping: Sheets, errors: Router.errors });
    expect(before(handlers)).toBe(0);
  });

  it.each([{}, { date: '2026-02-30' }, { date: '01.03.2026' }, null])('rejects %j', (payload) => {
    expect(thrownCode(() => setup().handlers.getBalanceBefore(payload))).toBe('VALIDATION');
  });
});
