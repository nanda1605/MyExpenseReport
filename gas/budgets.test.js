const { Budgets } = require('./budgets.js');
const { Handlers } = require('./handlers.js');
const { Router } = require('./router.js');
const { lockedRepo, thrownCode } = require('./test/memoryRepo.js');

function setup() {
  const world = lockedRepo();
  world.seed('Categories', [
    { id: 'food', name: 'Food', type: 'expense' },
    { id: 'salary', name: 'Salary', type: 'income' },
  ]);
  const handlers = Budgets.makeBudgetHandlers({ repo: world.repo, lock: world.lock, errors: Router.errors });
  return { ...world, handlers, rows: () => world.stored('Budgets') };
}

const budget = (change) => ({ category: 'food', month: 'default', amountCents: 20000, ...change });

it('registers its two actions', () => {
  const world = setup();
  const built = Handlers.build({
    users: { list: () => [] },
    repo: world.repo,
    lock: world.lock,
    shared: { errors: Router.errors },
    factories: { budgets: Budgets.makeBudgetHandlers },
  });
  expect(built).toHaveProperty('getBudgets');
  expect(built).toHaveProperty('saveBudget');
});

describe('getBudgets', () => {
  it('gives every budget, without empty rows', () => {
    const { handlers, seed } = setup();
    seed('Budgets', [budget(), { month: 'default' }, budget({ month: '2026-03', amountCents: 0 })]);
    expect(handlers.getBudgets()).toEqual([budget(), budget({ month: '2026-03', amountCents: 0 })]);
  });

  it('gives the first of two rows for the same category and month, which is the one saved to', () => {
    const { handlers, seed } = setup();
    seed('Budgets', [budget(), budget({ amountCents: 1 })]);
    expect(handlers.getBudgets()).toEqual([budget()]);
  });
});

describe('saveBudget', () => {
  it('adds a budget, then changes it in place', () => {
    const { handlers, rows, log } = setup();
    expect(handlers.saveBudget(budget())).toEqual(budget());
    handlers.saveBudget(budget({ amountCents: 25000 }));
    expect(rows()).toEqual([budget({ amountCents: 25000 })]);
    expect(log).toEqual(['lock 30000', 'release', 'lock 30000', 'release']);
  });

  it('keeps the default and a month apart', () => {
    const { handlers, rows } = setup();
    handlers.saveBudget(budget());
    handlers.saveBudget(budget({ month: '2026-03', amountCents: 5000 }));
    expect(rows()).toHaveLength(2);
  });

  it('takes 0, which stands for no budget', () => {
    const { handlers, rows } = setup();
    handlers.saveBudget(budget({ amountCents: 0 }));
    expect(rows()).toEqual([budget({ amountCents: 0 })]);
  });

  it.each([
    ['an unknown category', { category: 'nothing' }],
    ['an income category', { category: 'salary' }],
    ['a month that is none', { month: '2026-13' }],
    ['a day', { month: '2026-03-01' }],
    ['a negative amount', { amountCents: -1 }],
    ['a part of a cent', { amountCents: 1.5 }],
    ['an amount as text', { amountCents: '100' }],
  ])('refuses %s', (_, change) => {
    const { handlers, rows } = setup();
    expect(thrownCode(() => handlers.saveBudget(budget(change)))).toBe('VALIDATION');
    expect(rows()).toEqual([]);
  });

  it('refuses a request without a budget', () => {
    expect(thrownCode(() => setup().handlers.saveBudget(undefined))).toBe('VALIDATION');
  });
});
