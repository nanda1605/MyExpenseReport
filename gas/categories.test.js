const { Categories } = require('./categories.js');
const { Transactions } = require('./transactions.js');
const { Router } = require('./router.js');
const { Hash } = require('./hash.js');
const { lockedRepo, thrownCode } = require('./test/memoryRepo.js');

const ctx = { user: { email: 'member@example.com', displayName: 'Member', role: 'member' } };
const NEW_ID = '11111111-1111-4111-8111-111111111111';

const category = (overrides) => ({ id: 'food', name: 'Food', type: 'expense', icon: '🍽️', color: '#b91c1c', order: 0, archived: false, ...overrides });
const SEED = [
  category(),
  category({ id: 'rent', name: 'Rent', order: 1 }),
  category({ id: 'salary', name: 'Salary', type: 'income' }),
];

function setup() {
  const world = lockedRepo();
  world.seed('Categories', SEED);
  const handlers = Categories.makeCategoryHandlers({ repo: world.repo, lock: world.lock, errors: Router.errors });
  return { ...world, handlers, rows: () => world.stored('Categories') };
}

describe('listCategories', () => {
  it('returns every category, archived ones included, by type and then order', () => {
    const { handlers, seed } = setup();
    seed('Categories', [category({ id: 'old', name: 'Old', order: 2, archived: true })]);
    expect(handlers.listCategories().map((c) => c.id)).toEqual(['food', 'rent', 'old', 'salary']);
    expect(handlers.listCategories()[0]).toEqual(category());
  });

  it('skips a cleared row', () => {
    const { handlers, seed } = setup();
    seed('Categories', [{}]);
    expect(handlers.listCategories()).toHaveLength(3);
  });
});

// A row typed into the Sheet by hand may leave cells blank; the app sends what it was given back.
describe('a category row with blank cells', () => {
  const blank = { id: 'hand', name: 'Hand added', type: 'expense' };
  const filled = { ...blank, icon: '', color: '#0f766e', order: 0, archived: false };

  it('is listed with the defaults of a new category', () => {
    const { handlers, seed } = setup();
    seed('Categories', [blank]);
    expect(handlers.listCategories().find((c) => c.id === 'hand')).toEqual(filled);
  });

  it('can be sent back as listed, which fills the cells', () => {
    const { handlers, seed, rows } = setup();
    seed('Categories', [blank]);
    const listed = handlers.listCategories().find((c) => c.id === 'hand');
    expect(handlers.saveCategory({ ...listed, name: 'Renamed' }, ctx)).toEqual({ ...filled, name: 'Renamed' });
    expect(rows().at(-1)).toEqual({ ...filled, name: 'Renamed' });
  });
});

describe('saveCategory', () => {
  it('creates a category after the last one of its type', () => {
    const { handlers, rows, log } = setup();
    const saved = handlers.saveCategory({ id: NEW_ID, name: '  Pets ', type: 'expense' }, ctx);
    expect(saved).toEqual({ id: NEW_ID, name: 'Pets', type: 'expense', icon: '', color: '#0f766e', order: 2, archived: false });
    expect(rows().at(-1)).toEqual(saved);
    expect(log).toEqual(['lock 30000', 'release']);
  });

  it('writes one row when the same create is sent twice', () => {
    const { handlers, rows } = setup();
    handlers.saveCategory({ id: NEW_ID, name: 'Pets', type: 'expense' }, ctx);
    handlers.saveCategory({ id: NEW_ID, name: 'Pets', type: 'expense' }, ctx);
    expect(rows()).toHaveLength(4);
  });

  it('renames and reorders, keeping the fields that were not sent', () => {
    const { handlers, rows } = setup();
    handlers.saveCategory({ id: 'food', name: 'Groceries' }, ctx);
    handlers.saveCategory({ id: 'food', order: 5 }, ctx);
    expect(rows()[0]).toEqual(category({ name: 'Groceries', order: 5 }));
    expect(rows()).toHaveLength(3);
  });

  it('archives and restores without removing the row', () => {
    const { handlers, rows } = setup();
    handlers.saveCategory({ id: 'food', archived: true }, ctx);
    expect(rows()[0].archived).toBe(true);
    handlers.saveCategory({ id: 'food', archived: false }, ctx);
    expect(rows()).toEqual(SEED);
  });

  it('keeps existing transactions valid after archiving their category', () => {
    const { handlers, repo, lock } = setup();
    const transactions = Transactions.makeTransactionHandlers({ repo, lock, txHash: Hash.txHash, errors: Router.errors });
    const entry = { id: NEW_ID, date: '2026-03-01', type: 'expense', amountCents: 100, category: 'food' };
    transactions.addTransaction(entry, ctx);
    handlers.saveCategory({ id: 'food', archived: true }, ctx);
    expect(transactions.updateTransaction({ id: NEW_ID, patch: { category: 'food', amountCents: 200 } }, ctx).amountCents).toBe(200);
  });

  it.each(['Rent', ' rent ', 'RENT'])('rejects the name %j already used by that type', (name) => {
    const { handlers, rows } = setup();
    expect(thrownCode(() => handlers.saveCategory({ id: 'food', name }, ctx))).toBe('VALIDATION');
    expect(thrownCode(() => handlers.saveCategory({ id: NEW_ID, name, type: 'expense' }, ctx))).toBe('VALIDATION');
    expect(rows()).toEqual(SEED);
  });

  it('rejects a name that only an archived category has', () => {
    const { handlers } = setup();
    handlers.saveCategory({ id: 'rent', archived: true }, ctx);
    expect(thrownCode(() => handlers.saveCategory({ id: NEW_ID, name: 'Rent', type: 'expense' }, ctx))).toBe('VALIDATION');
  });

  it('allows the same name under the other type, and a new spelling of its own name', () => {
    const { handlers } = setup();
    expect(handlers.saveCategory({ id: NEW_ID, name: 'Rent', type: 'income' }, ctx).name).toBe('Rent');
    expect(handlers.saveCategory({ id: 'food', name: 'FOOD' }, ctx).name).toBe('FOOD');
  });

  // Two hand-typed rows with one name must still be possible to tidy up.
  it('can archive a category that already shares its name', () => {
    const { handlers, seed } = setup();
    seed('Categories', [category({ id: 'food-2' })]);
    expect(handlers.saveCategory({ id: 'food-2', name: 'Food', archived: true }, ctx).archived).toBe(true);
  });

  it('re-checks the name inside the lock', () => {
    const { handlers, rows, state } = setup();
    state.onWait = () => handlers.saveCategory({ id: '22222222-2222-4222-8222-222222222222', name: 'Pets', type: 'expense' }, ctx);
    expect(thrownCode(() => handlers.saveCategory({ id: NEW_ID, name: 'Pets', type: 'expense' }, ctx))).toBe('VALIDATION');
    expect(rows()).toHaveLength(4);
  });

  it('does not let the type of a category change', () => {
    const { handlers, rows } = setup();
    expect(thrownCode(() => handlers.saveCategory({ id: 'food', type: 'income' }, ctx))).toBe('VALIDATION');
    expect(rows()).toEqual(SEED);
  });

  it.each([
    ['no id', { id: undefined }],
    ['a short new id', { id: 'abc' }],
    ['a new id that is a formula', { id: '=HYPERLINK("x")' }],
    ['no name', { name: undefined }],
    ['a blank name', { name: '   ' }],
    ['an over-long name', { name: 'x'.repeat(51) }],
    ['a name that is not text', { name: 7 }],
    ['no type', { type: undefined }],
    ['an unknown type', { type: 'transfer' }],
    ['an over-long icon', { icon: 'x'.repeat(17) }],
    ['a color that is not #rrggbb', { color: 'red' }],
    ['a negative order', { order: -1 }],
    ['a fractional order', { order: 1.5 }],
    ['archived that is not true or false', { archived: 'yes' }],
  ])('rejects %s', (_, overrides) => {
    const { handlers, rows } = setup();
    const payload = { id: NEW_ID, name: 'Pets', type: 'expense', ...overrides };
    expect(thrownCode(() => handlers.saveCategory(payload, ctx))).toBe('VALIDATION');
    expect(rows()).toEqual(SEED);
  });

  it.each([undefined, null, 'text', []])('rejects the payload %j', (payload) => {
    expect(thrownCode(() => setup().handlers.saveCategory(payload, ctx))).toBe('VALIDATION');
  });
});

describe('reorderCategories', () => {
  // Another type's row and a cleared one lie between those being moved.
  function scattered() {
    const world = setup();
    world.seed('Categories', [{}, category({ id: 'fuel', name: 'Fuel', order: 2 })]);
    const write = vi.spyOn(world.store, 'write');
    return { ...world, write };
  }
  const orders = (rows) => Object.fromEntries(rows().filter((c) => c.id !== '').map((c) => [c.id, c.order]));

  it('numbers the categories as listed, in a single write', () => {
    const { handlers, rows, write, log } = scattered();
    const before = rows();
    const result = handlers.reorderCategories({ ids: ['fuel', 'food', 'rent'] }, ctx);
    expect(result.map((c) => [c.id, c.order])).toEqual([['fuel', 0], ['food', 1], ['rent', 2]]);
    expect(orders(rows)).toEqual({ fuel: 0, food: 1, rent: 2, salary: 0 });
    expect(write).toHaveBeenCalledTimes(1);
    expect(log).toEqual(['lock 30000', 'release']);
    // Nothing but the order changed, in any row.
    const rest = (list) => list.map(({ order, ...c }) => c);
    expect(rest(rows())).toEqual(rest(before));
  });

  it('changes nothing when the write fails', () => {
    const { handlers, rows, write } = scattered();
    const before = rows();
    write.mockImplementation(() => {
      throw new Error('Service error');
    });
    expect(() => handlers.reorderCategories({ ids: ['fuel', 'food', 'rent'] }, ctx)).toThrow('Service error');
    expect(rows()).toEqual(before);
  });

  it.each([
    ['nothing', undefined],
    ['no ids', { ids: [] }],
    ['a repeated id', { ids: ['food', 'food'] }],
    ['an unknown id', { ids: ['food', 'nope'] }],
    ['two types', { ids: ['food', 'salary'] }],
    ['an empty id', { ids: ['food', ''] }],
  ])('refuses %s, writing nothing', (_name, payload) => {
    const { handlers, write } = scattered();
    expect(thrownCode(() => handlers.reorderCategories(payload, ctx))).toBe('VALIDATION');
    expect(write).not.toHaveBeenCalled();
  });
});
