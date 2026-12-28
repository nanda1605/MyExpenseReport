const { Transactions } = require('./transactions.js');
const { Sheets } = require('./sheets.js');
const { Router } = require('./router.js');
const { Hash } = require('./hash.js');
const { Handlers } = require('./handlers.js');
const { lockedRepo } = require('./test/memoryRepo.js');

const ctx = { user: { email: 'owner@example.com', displayName: 'Owner', role: 'owner' } };
const partner = { user: { email: 'member@example.com', displayName: 'Member', role: 'member' } };

const NOW = '2026-03-05T10:00:00.000Z';
const ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';

const input = (overrides = {}) => ({
  id: ID,
  date: '2026-03-01',
  type: 'expense',
  amountCents: 1234,
  category: 'food',
  note: 'Lidl Berlin',
  ...overrides,
});

// The real repository over arrays, one per tab (row 1 is the header).
function memoryRepo() {
  const tabs = {};
  const rows = (tab) => (tabs[tab] ||= [Sheets.HEADERS[tab]]);
  const store = {
    lastRow: (tab) => rows(tab).length,
    read: (tab, row, col, numRows, numCols) =>
      rows(tab)
        .slice(row - 1, row - 1 + numRows)
        .map((r) => r.slice(col - 1, col - 1 + numCols)),
    write: (tab, row, col, values) => values.forEach((v, i) => (rows(tab)[row - 1 + i] = [...v])),
  };
  const repo = Sheets.makeRepo(store, (d) => d.toISOString().slice(0, 10));
  repo.append('Categories', [
    { id: 'food', name: 'Food', type: 'expense', icon: '', color: '', order: 0, archived: false },
    { id: 'old', name: 'Old', type: 'expense', icon: '', color: '', order: 1, archived: true },
    { id: 'salary', name: 'Salary', type: 'income', icon: '', color: '', order: 0, archived: false },
  ]);
  return { repo, stored: () => rows('Transactions').slice(1).map((r) => Sheets.rowToObject('Transactions', r)) };
}

function setup() {
  const { repo, stored } = memoryRepo();
  const log = [];
  const state = { held: false, onWait: null };
  const lock = {
    waitLock: (ms) => {
      const hook = state.onWait;
      state.onWait = null;
      if (hook) hook(); // another request runs to completion while this one waits
      expect(state.held).toBe(false);
      state.held = true;
      log.push(`lock ${ms}`);
    },
    releaseLock: () => {
      state.held = false;
      log.push('release');
    },
  };
  const spied = {
    ...repo,
    append: (...args) => {
      expect(state.held).toBe(true);
      return repo.append(...args);
    },
    updateRow: (...args) => {
      expect(state.held).toBe(true);
      return repo.updateRow(...args);
    },
  };
  const handlers = Transactions.makeTransactionHandlers({
    repo: spied,
    lock,
    txHash: Hash.txHash,
    errors: Router.errors,
    now: () => NOW,
  });
  return { handlers, repo: spied, stored, log, state };
}

const thrownCode = (fn) => {
  try {
    fn();
  } catch (err) {
    return err.code;
  }
  throw new Error('expected the handler to throw');
};

describe('addTransaction', () => {
  it('stores the entry with a hash, attribution and timestamps', () => {
    const { handlers, stored } = setup();
    const result = handlers.addTransaction(input(), ctx);
    expect(result).toEqual({
      ...input(),
      account: '',
      source: 'manual',
      createdBy: 'owner@example.com',
      createdByName: 'Owner',
      updatedBy: 'owner@example.com',
      importBatchId: '',
      hash: Hash.txHash('2026-03-01', 1234, 'Lidl Berlin'),
      createdAt: NOW,
      updatedAt: NOW,
      deleted: false,
    });
    expect(stored()).toEqual([result]);
  });

  it('[US-4] takes attribution from the signed-in user, never from the client', () => {
    const { handlers } = setup();
    const forged = input({
      createdBy: 'evil@example.com',
      createdByName: 'Evil',
      updatedBy: 'evil@example.com',
      source: 'import',
      importBatchId: 'x',
      hash: 'x',
      deleted: true,
    });
    expect(handlers.addTransaction(forged, partner)).toMatchObject({
      createdBy: 'member@example.com',
      createdByName: 'Member',
      updatedBy: 'member@example.com',
      source: 'manual',
      importBatchId: '',
      hash: Hash.txHash('2026-03-01', 1234, 'Lidl Berlin'),
      deleted: false,
    });
  });

  it('accepts an archived category and a missing note', () => {
    const { handlers } = setup();
    expect(handlers.addTransaction(input({ category: 'old', note: undefined }), ctx)).toMatchObject({ category: 'old', note: '' });
  });

  it.each([
    ['no id', { id: undefined }],
    ['a short id', { id: 'abc' }],
    ['an id with other characters', { id: '=HYPERLINK("x")' }],
    ['no date', { date: undefined }],
    ['a date in the wrong format', { date: '01.03.2026' }],
    ['a date that does not exist', { date: '2026-02-30' }],
    ['an unknown type', { type: 'transfer' }],
    ['a zero amount', { amountCents: 0 }],
    ['a negative amount', { amountCents: -5 }],
    ['a fractional amount', { amountCents: 12.5 }],
    ['a text amount', { amountCents: '1234' }],
    ['no category', { category: undefined }],
    ['an unknown category', { category: 'nope' }],
    ['a note that is not text', { note: 42 }],
    ['an over-long note', { note: 'x'.repeat(1001) }],
    ['an over-long account', { account: 'x'.repeat(1001) }],
  ])('rejects %s with VALIDATION', (_, overrides) => {
    const { handlers, stored } = setup();
    expect(thrownCode(() => handlers.addTransaction(input(overrides), ctx))).toBe('VALIDATION');
    expect(stored()).toEqual([]);
  });

  it.each([undefined, null, 'text', []])('rejects the payload %j', (payload) => {
    const { handlers } = setup();
    expect(thrownCode(() => handlers.addTransaction(payload, ctx))).toBe('VALIDATION');
  });

  it.each([
    ['an expense under an income category', { type: 'expense', category: 'salary' }],
    ['income under an expense category', { type: 'income', category: 'food' }],
  ])('rejects %s', (_, overrides) => {
    const { handlers, stored } = setup();
    expect(thrownCode(() => handlers.addTransaction(input(overrides), ctx))).toBe('VALIDATION');
    expect(stored()).toEqual([]);
  });

  it('accepts income under an income category', () => {
    const { handlers } = setup();
    expect(handlers.addTransaction(input({ type: 'income', category: 'salary' }), ctx).type).toBe('income');
  });

  it('returns the existing row when the same id is sent again', () => {
    const { handlers, stored } = setup();
    const first = handlers.addTransaction(input(), ctx);
    expect(handlers.addTransaction(input({ amountCents: 999 }), partner)).toEqual(first);
    expect(stored()).toHaveLength(1);
  });

  // The first reply may have been lost, and the Sheet edited by hand since.
  it('returns the saved row on a retry even if it would no longer pass validation', () => {
    const { handlers } = setup();
    const first = handlers.addTransaction(input(), ctx);
    expect(handlers.addTransaction(input({ category: 'gone' }), ctx)).toEqual(first);
  });

  it('appends one row when two requests with the same id overlap', () => {
    const { handlers, stored, state } = setup();
    let second;
    state.onWait = () => {
      second = handlers.addTransaction(input(), ctx);
    };
    const first = handlers.addTransaction(input(), ctx);
    expect(stored()).toHaveLength(1);
    expect(first).toEqual(second);
  });
});

describe('updateTransaction', () => {
  const added = () => {
    const env = setup();
    env.handlers.addTransaction(input(), ctx);
    return env;
  };

  it('changes the fields, sets updatedBy and keeps createdBy', () => {
    const { handlers, stored } = added();
    const result = handlers.updateTransaction({ id: ID, patch: { category: 'old', account: 'Cash' } }, partner);
    expect(result).toMatchObject({
      category: 'old',
      account: 'Cash',
      createdBy: 'owner@example.com',
      createdByName: 'Owner',
      updatedBy: 'member@example.com',
      updatedAt: NOW,
    });
    expect(stored()).toEqual([result]);
  });

  it.each([
    ['date', '2026-03-02'],
    ['amountCents', 5000],
    ['note', 'Rewe'],
  ])('recomputes the hash when %s changes', (key, value) => {
    const { handlers } = added();
    const result = handlers.updateTransaction({ id: ID, patch: { [key]: value } }, ctx);
    expect(result.hash).toBe(Hash.txHash(result.date, result.amountCents, result.note));
    expect(result.hash).not.toBe(Hash.txHash('2026-03-01', 1234, 'Lidl Berlin'));
  });

  it.each(['id', 'createdBy', 'createdByName', 'updatedBy', 'hash', 'deleted', 'source', 'importBatchId', 'constructor'])(
    'rejects a patch of %s',
    (key) => {
      const { handlers, stored } = added();
      const before = stored();
      expect(thrownCode(() => handlers.updateTransaction({ id: ID, patch: { [key]: 'x' } }, ctx))).toBe('VALIDATION');
      expect(stored()).toEqual(before);
    },
  );

  it.each([
    ['no patch', undefined],
    ['an empty patch', {}],
    ['a bad amount', { amountCents: 0 }],
    ['a bad date', { date: '2026-13-01' }],
    ['a bad type', { type: 'x' }],
    ['an unknown category', { category: 'nope' }],
  ])('rejects %s', (_, patch) => {
    const { handlers } = added();
    expect(thrownCode(() => handlers.updateTransaction({ id: ID, patch }, ctx))).toBe('VALIDATION');
  });

  it.each([
    ['only the category, to one of the other type', { category: 'salary' }],
    ['only the type', { type: 'income' }],
  ])('rejects changing %s', (_, patch) => {
    const { handlers, stored } = added();
    const before = stored();
    expect(thrownCode(() => handlers.updateTransaction({ id: ID, patch }, ctx))).toBe('VALIDATION');
    expect(stored()).toEqual(before);
  });

  it('accepts changing type and category together', () => {
    const { handlers } = added();
    const result = handlers.updateTransaction({ id: ID, patch: { type: 'income', category: 'salary' } }, ctx);
    expect(result).toMatchObject({ type: 'income', category: 'salary' });
  });

  it('answers NOT_FOUND for an unknown or deleted id', () => {
    const { handlers } = added();
    expect(thrownCode(() => handlers.updateTransaction({ id: OTHER_ID, patch: { note: 'x' } }, ctx))).toBe('NOT_FOUND');
    handlers.deleteTransaction({ id: ID }, ctx);
    expect(thrownCode(() => handlers.updateTransaction({ id: ID, patch: { note: 'x' } }, ctx))).toBe('NOT_FOUND');
  });
});

describe('deleteTransaction', () => {
  it('flags the row and leaves it in place', () => {
    const { handlers, stored } = setup();
    handlers.addTransaction(input(), ctx);
    handlers.deleteTransaction({ id: ID }, partner);
    expect(stored()).toEqual([expect.objectContaining({ id: ID, deleted: true, updatedBy: 'member@example.com' })]);
  });

  it('can be repeated, and does not change who deleted it', () => {
    const { handlers, stored } = setup();
    handlers.addTransaction(input(), ctx);
    handlers.deleteTransaction({ id: ID }, partner);
    expect(handlers.deleteTransaction({ id: ID }, ctx)).toMatchObject({ deleted: true, updatedBy: 'member@example.com' });
    expect(stored()).toHaveLength(1);
  });

  it('answers NOT_FOUND for an unknown id', () => {
    const { handlers } = setup();
    expect(thrownCode(() => handlers.deleteTransaction({ id: OTHER_ID }, ctx))).toBe('NOT_FOUND');
  });
});

describe('listTransactions', () => {
  const ids = (n) => `0000000${n}-0000-4000-8000-000000000000`;

  it('returns the live rows inside the inclusive range', () => {
    const { handlers } = setup();
    ['2026-02-28', '2026-03-01', '2026-03-31', '2026-04-01', '2026-03-15'].forEach((date, i) =>
      handlers.addTransaction(input({ id: ids(i), date }), ctx),
    );
    handlers.deleteTransaction({ id: ids(4) }, ctx);
    const result = handlers.listTransactions({ from: '2026-03-01', to: '2026-03-31' }, ctx);
    expect(result.map((t) => t.date)).toEqual(['2026-03-01', '2026-03-31']);
  });

  // Listing takes no lock, so another request can write between choosing the rows and reading them.
  it.each([
    ['deleted', (handlers) => handlers.deleteTransaction({ id: ID }, partner)],
    ['moved out of the range', (handlers) => handlers.updateTransaction({ id: ID, patch: { date: '2026-04-02' } }, partner)],
  ])('leaves out a row %s while the list was being read', (_, change) => {
    const { handlers, repo } = setup();
    handlers.addTransaction(input(), ctx);
    const readRows = repo.readRows;
    repo.readRows = (...args) => {
      repo.readRows = readRows;
      change(handlers);
      return readRows(...args);
    };
    expect(handlers.listTransactions({ from: '2026-03-01', to: '2026-03-31' }, ctx)).toEqual([]);
  });

  it('reads without taking the lock', () => {
    const { handlers, log } = setup();
    handlers.listTransactions({ from: '2026-03-01', to: '2026-03-31' }, ctx);
    expect(log).toEqual([]);
  });

  it.each([
    undefined,
    {},
    { from: '2026-03-01' },
    { from: '2026-03-31', to: '2026-03-01' },
    { from: 'March', to: '2026-03-31' },
  ])('rejects the range %j', (payload) => {
    const { handlers } = setup();
    expect(thrownCode(() => handlers.listTransactions(payload, ctx))).toBe('VALIDATION');
  });
});

describe('locking', () => {
  it('wraps every write in a 30 s lock and releases it', () => {
    const { handlers, log } = setup();
    handlers.addTransaction(input(), ctx);
    handlers.updateTransaction({ id: ID, patch: { note: 'x' } }, ctx);
    handlers.deleteTransaction({ id: ID }, ctx);
    expect(log).toEqual(Array(3).fill(['lock 30000', 'release']).flat());
  });

  it('releases the lock when the write fails', () => {
    const { handlers, repo, state } = setup();
    repo.append = () => {
      throw new Error('quota');
    };
    expect(() => handlers.addTransaction(input(), ctx)).toThrow('quota');
    expect(() => handlers.updateTransaction({ id: OTHER_ID, patch: { note: 'x' } }, ctx)).toThrow();
    expect(state.held).toBe(false);
  });
});

describe('registration', () => {
  it('Handlers.build adds the four actions from the factory', () => {
    const { repo } = memoryRepo();
    const handlers = Handlers.build({
      users: { list: () => [] },
      repo,
      lock: {},
      shared: { txHash: Hash.txHash, mapping: Sheets, errors: Router.errors },
      factories: { transactions: Transactions.makeTransactionHandlers },
    });
    expect(Object.keys(handlers).sort()).toEqual([
      'addTransaction',
      'deleteTransaction',
      'getMe',
      'listTransactions',
      'listUsers',
      'updateTransaction',
    ]);
  });
});

describe('listTransactions and the balance agree', () => {
  // Typed into the Sheet by hand. Compared as text, "2026-1-5" would fall inside the year 2026.
  it('leaves out a date that is not written YYYY-MM-DD, as getBalanceBefore does', () => {
    const { repo, seed, lock } = lockedRepo();
    const row = (id, date) => ({ id, date, type: 'income', amountCents: 100, deleted: false });
    seed('Transactions', [row('row-1', '2026-1-5'), row('row-2', '05.01.2026'), row('row-3', '2026-03-01')]);
    const handlers = Transactions.makeTransactionHandlers({ repo, lock, txHash: Hash.txHash, errors: Router.errors });
    const listed = handlers.listTransactions({ from: '2026-01-01', to: '2026-12-31' });
    expect(listed.map((t) => t.date)).toEqual(['2026-03-01']);
  });
});
