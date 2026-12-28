const { Imports } = require('./imports.js');
const { Router } = require('./router.js');
const { Hash } = require('./hash.js');
const { lockedRepo, thrownCode } = require('./test/memoryRepo.js');

const BATCH = 'bbbbbbbb-1111-4111-8111-111111111111';
const NEXT = 'bbbbbbbb-2222-4222-8222-222222222222';
const AT = '2026-03-05T09:00:00.000Z';
const owner = { user: { email: 'owner@example.com', displayName: 'Owner' } };
const member = { user: { email: 'member@example.com', displayName: 'Member' } };

const line = (i, over) => ({ date: '2026-03-01', note: `booking ${i}`, amountCents: 100 + i, type: 'expense', category: 'groceries', ...over });
const statement = Array.from({ length: 120 }, (_, i) => line(i));
// Every twelfth line is already in the Sheet: 10 of them.
const already = statement.filter((_, i) => i % 12 === 0);
const stored = (row, over) => ({
  id: `old-${row.note}`, ...row, hash: Hash.txHash(row.date, row.amountCents, row.note), source: 'manual', deleted: false, ...over,
});
const request = (rows, batchId = BATCH) => ({ batchId, filename: 'march.csv', rows });

const batch = (overrides) => ({
  batchId: 'b1', filename: 'march.csv', importedAt: '2026-03-02T10:00:00.000Z', importedBy: 'owner@example.com',
  rowCount: 12, skippedDuplicates: 3, status: 'active', ...overrides,
});

function setup() {
  const world = lockedRepo();
  world.seed('Categories', [{ id: 'groceries', type: 'expense' }, { id: 'salary', type: 'income' }]);
  let next = 0;
  const writes = [];
  const failing = new Set(); // 'append Transactions', 'updateRow Imports', ... to break a run there
  const attempt = (method, tab) => {
    if (failing.delete(`${method} ${tab}`)) throw new Error('the Sheet is unavailable');
  };
  const repo = {
    ...world.repo,
    append: (tab, rows) => {
      attempt('append', tab);
      writes.push(`append ${tab} ${rows.length}`);
      world.repo.append(tab, rows);
    },
    updateRow: (tab, rowIndex, obj) => {
      attempt('updateRow', tab);
      world.repo.updateRow(tab, rowIndex, obj);
    },
  };
  let clock = AT;
  const handlers = Imports.makeImportHandlers({
    repo,
    lock: world.lock,
    errors: Router.errors,
    txHash: Hash.txHash,
    exactHash: Hash.exactHash,
    newId: () => `generated-${(next += 1)}`,
    now: () => clock,
  });
  const live = () => world.stored('Transactions').filter((t) => !t.deleted);
  const later = () => {
    clock = '2026-03-09T09:00:00.000Z';
  };
  return { ...world, repo, handlers, writes, live, failing, later, rows: () => world.stored('Transactions') };
}

describe('listImports', () => {
  it('returns the batches newest first, with undoneAt only where set', () => {
    const { handlers, seed } = setup();
    const undone = batch({ batchId: 'b2', importedAt: '2026-04-02T10:00:00.000Z', status: 'undone', undoneAt: '2026-04-03T08:00:00.000Z' });
    seed('Imports', [batch(), undone, {}]);
    expect(handlers.listImports()).toStrictEqual([undone, batch()]);
  });

  it('fills blank counts and status', () => {
    const { handlers, seed } = setup();
    seed('Imports', [{ batchId: 'b1' }]);
    expect(handlers.listImports()).toStrictEqual([
      { batchId: 'b1', filename: '', importedAt: '', importedBy: '', rowCount: 0, skippedDuplicates: 0, status: 'active' },
    ]);
  });

  it('returns nothing for an empty tab', () => {
    expect(setup().handlers.listImports()).toEqual([]);
  });
});

describe('bulkAddTransactions', () => {
  // The app calls it by this name, which a server that does not know `skip` refuses.
  it('is also importStatement', () => {
    const { handlers, stored } = setup();
    expect(handlers.importStatement(request([line(500, { skip: true }), line(501)]), owner)).toMatchObject({ added: 1, skipped: 1 });
    expect(stored('Transactions').map((t) => t.note)).not.toContain('booking 500');
  });

  it('[US-2] adds 110 of 120 rows when 10 already exist, in one write', () => {
    const { handlers, seed, live, writes } = setup();
    seed('Transactions', already.map((r) => stored(r)));
    expect(handlers.bulkAddTransactions(request(statement), owner)).toEqual({ batchId: BATCH, added: 110, skipped: 10 });
    expect(live()).toHaveLength(120);
    // The record goes first, so that an interrupted import can be completed from it.
    expect(writes).toEqual(['append Imports 1', 'append Transactions 110']);
  });

  it('writes each row as an import by the caller, with its own hash and not the one sent', () => {
    const { handlers, rows } = setup();
    handlers.bulkAddTransactions(request([line(0, { hash: 'forged', createdBy: 'other@example.com' })]), member);
    expect(rows()[0]).toMatchObject({
      id: 'generated-1', date: '2026-03-01', note: 'booking 0', amountCents: 100, type: 'expense', category: 'groceries',
      source: 'import', importBatchId: BATCH, hash: Hash.txHash('2026-03-01', 100, 'booking 0'),
      createdBy: 'member@example.com', createdByName: 'Member', updatedBy: 'member@example.com',
      createdAt: AT, updatedAt: AT, deleted: false,
    });
  });

  it('records the batch', () => {
    const { handlers, seed } = setup();
    seed('Transactions', [stored(line(0))]);
    handlers.bulkAddTransactions(request([line(0), line(1)]), member);
    expect(handlers.listImports()).toStrictEqual([
      { batchId: BATCH, filename: 'march.csv', importedAt: AT, importedBy: 'member@example.com', rowCount: 1, skippedDuplicates: 1, status: 'active' },
    ]);
  });

  it('keeps both of two identical rows of one file', () => {
    const { handlers } = setup();
    expect(handlers.bulkAddTransactions(request([line(0), line(0)]), owner)).toMatchObject({ added: 2, skipped: 0 });
  });

  it('adds a duplicate the user re-included with force', () => {
    const { handlers, seed, live } = setup();
    seed('Transactions', [stored(line(0))]);
    expect(handlers.bulkAddTransactions(request([line(0, { force: true })]), owner)).toMatchObject({ added: 1, skipped: 0 });
    expect(live()).toHaveLength(2);
  });

  // The match it was skipped for may have been deleted since the preview.
  it('never writes a row marked skip, and counts it as skipped', () => {
    const { handlers, stored } = setup();
    const sent = request([line(500, { skip: true, category: null }), line(501, { skip: true }), line(502)]);
    expect(handlers.bulkAddTransactions(sent, owner)).toMatchObject({ added: 1, skipped: 2 });
    expect(stored('Transactions').map((t) => t.note)).not.toContain('booking 501');
  });

  it('refuses a retry that differs in what it skips', () => {
    const { handlers } = setup();
    handlers.bulkAddTransactions(request([line(500, { skip: true })]), owner);
    expect(thrownCode(() => handlers.bulkAddTransactions(request([line(500)]), owner))).toBe('VALIDATION');
  });

  it('answers a retry with the first result and writes nothing', () => {
    const { handlers, seed, writes } = setup();
    seed('Transactions', [stored(line(0))]);
    const first = handlers.bulkAddTransactions(request([line(0, { force: true }), line(1)]), owner);
    writes.length = 0;
    expect(handlers.bulkAddTransactions(request([line(0, { force: true }), line(1)]), owner)).toEqual(first);
    expect(writes).toEqual([]);
  });

  it('writes once when the same request runs twice at the same time', () => {
    const { handlers, state, live } = setup();
    let other;
    state.onWait = () => {
      other = handlers.bulkAddTransactions(request([line(0)]), owner);
    };
    expect(handlers.bulkAddTransactions(request([line(0)]), owner)).toEqual(other);
    expect(live()).toHaveLength(1);
  });

  // Both partners import the same statement: the second must see what the first wrote.
  it('looks for duplicates after it has the lock', () => {
    const { handlers, state, live } = setup();
    state.onWait = () => handlers.bulkAddTransactions(request([line(0)], NEXT), member);
    expect(handlers.bulkAddTransactions(request([line(0)]), owner)).toMatchObject({ added: 0, skipped: 1 });
    expect(live()).toHaveLength(1);
  });

  const record = (rowCount, skippedDuplicates, over) => ({
    batchId: BATCH, filename: 'march.csv', importedAt: AT, importedBy: 'owner@example.com', rowCount, skippedDuplicates,
    status: 'active', ...over,
  });

  it('completes an import that stopped after the rows, with the details of the first try', () => {
    const { handlers, seed, live, failing, later } = setup();
    seed('Transactions', [stored(line(0))]);
    const sent = request([line(0, { force: true }), line(0), line(1)]);
    failing.add('updateRow Imports');
    expect(() => handlers.bulkAddTransactions(sent, owner)).toThrow('unavailable');
    later();
    expect(handlers.bulkAddTransactions(sent, owner)).toEqual({ batchId: BATCH, added: 2, skipped: 1 });
    expect(live()).toHaveLength(3);
    expect(handlers.listImports()).toStrictEqual([record(2, 1)]);
  });

  it('adds the rows on the retry when an earlier try stopped before writing them', () => {
    const { handlers, seed, live, failing, later } = setup();
    failing.add('append Transactions');
    expect(() => handlers.bulkAddTransactions(request([line(0), line(1)]), owner)).toThrow('unavailable');
    // Nothing was imported, so the history does not list it.
    expect(handlers.listImports()).toEqual([]);

    seed('Transactions', [stored(line(0))]); // entered by hand in the meantime
    later();
    expect(handlers.bulkAddTransactions(request([line(0), line(1)]), owner)).toEqual({ batchId: BATCH, added: 1, skipped: 1 });
    expect(live()).toHaveLength(2);
    expect(handlers.listImports()).toStrictEqual([record(1, 1)]);
  });

  it('lists an interrupted import whose rows were written, so that it can be undone', () => {
    const { handlers, live, failing } = setup();
    failing.add('updateRow Imports');
    expect(() => handlers.bulkAddTransactions(request([line(0)]), owner)).toThrow('unavailable');
    expect(handlers.listImports()).toStrictEqual([record(1, 0)]);
    expect(handlers.undoImport({ batchId: BATCH }, owner)).toEqual({ removed: 1 });
    expect(handlers.bulkAddTransactions(request([line(0)]), owner)).toMatchObject({ added: 1 });
    expect(live()).toEqual([]);
  });

  describe.each([
    ['finished', []],
    ['interrupted', ['updateRow Imports']],
  ])('reusing the batch id of a %s import', (_, failures) => {
    it.each([
      ['fewer rows', request([line(0)]), owner],
      ['other rows', request([line(0), line(2)]), owner],
      // The same row to the duplicate check, but not what was sent the first time.
      ['a note in other capitals', request([line(0), line(1, { note: 'BOOKING 1' })]), owner],
      ['a note with an accent', request([line(0), line(1, { note: 'bóoking 1' })]), owner],
      ['a note with more spaces', request([line(0), line(1, { note: 'booking  1' })]), owner],
      ['another file name', { ...request([line(0), line(1)]), filename: 'april.csv' }, owner],
      ['another caller', request([line(0), line(1)]), member],
    ])('is refused with %s, and changes nothing', (_name, payload, ctx) => {
      const { handlers, failing, writes } = setup();
      failures.forEach((f) => failing.add(f));
      try {
        handlers.bulkAddTransactions(request([line(0), line(1)]), owner);
      } catch {
        // the interrupted case
      }
      writes.length = 0;
      expect(thrownCode(() => handlers.bulkAddTransactions(payload, ctx))).toBe('VALIDATION');
      expect(writes).toEqual([]);
      expect(handlers.listImports()).toStrictEqual([record(2, 0)]);
    });
  });

  // Only if the history row was removed by hand. Making one up could record wrong counts.
  it('refuses a batch id that rows carry but the history does not know', () => {
    const { handlers, seed, writes } = setup();
    seed('Transactions', [stored(line(0), { importBatchId: BATCH })]);
    expect(thrownCode(() => handlers.bulkAddTransactions(request([line(0)]), owner))).toBe('VALIDATION');
    expect(writes).toEqual([]);
  });

  it.each([
    ['no category', { category: null }],
    ['an unknown category', { category: 'gone' }],
    ['a category of the other type', { category: 'salary' }],
    ['a date that does not exist', { date: '2026-02-30' }],
    ['an unknown type', { type: 'transfer' }],
    ['a zero amount', { amountCents: 0 }],
    ['a note that is not text', { note: 7 }],
    ['a force that is not true or false', { force: 'yes' }],
    ['a skip that is not true or false', { skip: 'yes' }],
  ])('refuses the whole file for a row with %s', (_, over) => {
    const { handlers, writes } = setup();
    expect(thrownCode(() => handlers.bulkAddTransactions(request([line(0), line(1, over)]), owner))).toBe('VALIDATION');
    expect(writes).toEqual([]);
  });

  it('does not ask a skipped duplicate for a category', () => {
    const { handlers, seed } = setup();
    seed('Transactions', [stored(line(0))]);
    expect(handlers.bulkAddTransactions(request([line(0, { category: null }), line(1)]), owner)).toMatchObject({ added: 1, skipped: 1 });
  });

  it.each([
    ['nothing', undefined],
    ['no batch id', { filename: 'a.csv', rows: [line(0)] }],
    ['no file name', { batchId: BATCH, rows: [line(0)] }],
    ['no rows', request([])],
    ['a row that is not an object', request([null])],
  ])('refuses %s', (_, payload) => {
    expect(thrownCode(() => setup().handlers.bulkAddTransactions(payload, owner))).toBe('VALIDATION');
  });
});

describe('undoImport', () => {
  it('[US-2] removes the 110 imported rows, leaves the 10 others, and allows the import again', () => {
    const { handlers, seed, live, rows } = setup();
    seed('Transactions', already.map((r) => stored(r)));
    handlers.bulkAddTransactions(request(statement), owner);

    expect(handlers.undoImport({ batchId: BATCH }, member)).toEqual({ removed: 110 });
    expect(live().map((t) => t.id)).toEqual(already.map((r) => `old-${r.note}`));
    expect(rows().filter((t) => t.deleted).every((t) => t.updatedBy === 'member@example.com')).toBe(true);
    expect(handlers.listImports()).toMatchObject([{ status: 'undone', undoneAt: AT }]);

    expect(handlers.bulkAddTransactions(request(statement, NEXT), owner)).toMatchObject({ added: 110, skipped: 10 });
  });

  it('removes nothing the second time', () => {
    const { handlers } = setup();
    handlers.bulkAddTransactions(request([line(0)]), owner);
    handlers.undoImport({ batchId: BATCH }, owner);
    expect(handlers.undoImport({ batchId: BATCH }, owner)).toEqual({ removed: 0 });
  });

  it('returns NOT_FOUND for an unknown batch and VALIDATION without one', () => {
    const { handlers } = setup();
    expect(thrownCode(() => handlers.undoImport({ batchId: NEXT }, owner))).toBe('NOT_FOUND');
    expect(thrownCode(() => handlers.undoImport({}, owner))).toBe('VALIDATION');
  });
});
