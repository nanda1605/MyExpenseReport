const { Sheets } = require('./sheets.js');

// The spreadsheet's time zone. Sheets returns a date cell as a Date at local midnight there.
const TZ = 'Europe/Berlin';
const fmtDate = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d); // en-CA gives YYYY-MM-DD
const berlinMidnight = (iso) => {
  // The UTC instant of 00:00 Berlin time on that day (UTC+1 in winter, UTC+2 in summer).
  for (const offset of [1, 2]) {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCHours(-offset);
    if (fmtDate(d) === iso && new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(d) === '00') return d;
  }
  throw new Error(`no midnight for ${iso}`);
};

// One canonical row per tab, in HEADERS order, as Sheets would return it.
const ROWS = {
  Transactions: [
    'b1f6c0de-0000-4000-8000-000000000001', '2026-03-01', 'expense', 12.34, 'groceries', 'LIDL Berlin', '',
    'manual', 'owner@example.com', 'Owner', 'owner@example.com', '', '1a2b3c4d5e6f70', '2026-03-01T09:15:00.000Z',
    '2026-03-01T09:15:00.000Z', false,
  ],
  Categories: ['groceries', 'Groceries', 'expense', '🛒', '#15803d', 1, false],
  Budgets: ['groceries', '2026-03', 300],
  Rules: ['LIDL', 'groceries', 0, false, 'rule-1', false],
  Imports: ['batch-1', 'march.csv', '2026-04-02T18:00:00.000Z', 'owner@example.com', 110, 10, 'active', '', 'h0001e5'],
  Users: ['owner@example.com', 'Owner', 'owner', '#0f766e', true],
  Settings: ['EUR', 'de-DE', 1, 0, ''],
  Securities: ['share-1', 'Sample ETF', 'etf', 'AMS:TEST', 'EUR', '', 118.25, false],
  ShareTrades: ['trade-1', '2026-03-01', 'share-1', 'buy', 0.689, 101.57, 0.99, 70, 'Partner 1', 'owner@example.com', '2026-03-01T09:15:00.000Z', '2026-03-01T09:15:00.000Z', false],
};

describe('HEADERS', () => {
  it('has the nine tabs, with the spec columns', () => {
    expect(Object.keys(Sheets.HEADERS)).toEqual([
      'Transactions', 'Categories', 'Budgets', 'Rules', 'Imports', 'Users', 'Settings', 'Securities', 'ShareTrades',
    ]);
    expect(Sheets.HEADERS.Transactions).toEqual([
      'id', 'date', 'type', 'amount', 'category', 'note', 'account', 'source', 'createdBy', 'createdByName',
      'updatedBy', 'importBatchId', 'hash', 'createdAt', 'updatedAt', 'deleted',
    ]);
    expect(Sheets.HEADERS.Rules).toEqual(['pattern', 'category', 'order', 'isRegex', 'id', 'deleted']);
    expect(Sheets.HEADERS.Imports).toEqual([
      'batchId', 'filename', 'importedAt', 'importedBy', 'rowCount', 'skippedDuplicates', 'status', 'undoneAt',
      'requestHash',
    ]);
    expect(Sheets.HEADERS.Users).toEqual(['email', 'displayName', 'role', 'color', 'active']);
    expect(Sheets.HEADERS.Settings).toEqual(['currency', 'locale', 'weekStart', 'openingBalanceCents', 'importProfiles']);
  });

  it('marks every column that must be stored as plain text', () => {
    // Without plain-text format, Sheets turns "2026-03" into a date and a hash such as "1e5" into a number.
    expect(Sheets.textColumns('Transactions')).toEqual([
      'id', 'date', 'type', 'category', 'note', 'account', 'source', 'createdBy', 'createdByName', 'updatedBy',
      'importBatchId', 'hash', 'createdAt', 'updatedAt',
    ]);
    expect(Sheets.textColumns('Budgets')).toEqual(['category', 'month']);
    expect(Sheets.textColumns('Settings')).toEqual(['currency', 'locale', 'importProfiles']);
  });
});

describe('rowToObject and objectToRow', () => {
  it.each(Object.keys(ROWS))('round-trips a %s row unchanged', (tab) => {
    expect(Sheets.objectToRow(tab, Sheets.rowToObject(tab, ROWS[tab], fmtDate))).toEqual(ROWS[tab]);
  });

  it('exposes amounts as integer cents and stores them as decimals', () => {
    const tx = Sheets.rowToObject('Transactions', ROWS.Transactions, fmtDate);
    expect(tx.amountCents).toBe(1234);
    expect(tx).not.toHaveProperty('amount');
    expect(Sheets.objectToRow('Transactions', { ...tx, amountCents: 1234 })[3]).toBe(12.34);
    expect(Sheets.rowToObject('Budgets', ROWS.Budgets, fmtDate).amountCents).toBe(30000);
  });

  it('rounds float noise in stored amounts to the nearest cent', () => {
    const row = [...ROWS.Transactions];
    row[3] = 0.1 + 0.2;
    expect(Sheets.rowToObject('Transactions', row, fmtDate).amountCents).toBe(30);
  });

  it('round-trips every cent amount up to 1.000.000,00 €', () => {
    for (let cents = 0; cents <= 100000000; cents += 997) {
      const row = Sheets.objectToRow('Budgets', { category: 'x', month: 'default', amountCents: cents });
      expect(Sheets.rowToObject('Budgets', row, fmtDate).amountCents).toBe(cents);
    }
  });

  it('keeps booleans and ISO strings as they are', () => {
    const tx = Sheets.rowToObject('Transactions', ROWS.Transactions, fmtDate);
    expect(tx.deleted).toBe(false);
    expect(tx.date).toBe('2026-03-01');
    expect(tx.createdAt).toBe('2026-03-01T09:15:00.000Z');
  });

  it.each([
    [true, true],
    ['TRUE', true],
    ['true', true],
    [false, false],
    ['FALSE', false],
    ['yes', false],
    [1, false],
    ['', false],
  ])('reads the boolean cell %j as %j', (cell, expected) => {
    const row = [...ROWS.Users];
    row[4] = cell;
    expect(Sheets.rowToObject('Users', row, fmtDate).active).toBe(expected);
  });

  describe('a date cell that Sheets turned into a Date', () => {
    it.each(['2026-03-28', '2026-03-29', '2026-03-30', '2026-10-24', '2026-10-25', '2026-10-26'])(
      'reads %s (around a DST change) as the same calendar day',
      (iso) => {
        const row = [...ROWS.Transactions];
        row[1] = berlinMidnight(iso);
        expect(Sheets.rowToObject('Transactions', row, fmtDate).date).toBe(iso);
      },
    );

    it('would be a day early with toISOString, which is why fmtDate is injected', () => {
      expect(berlinMidnight('2026-03-29').toISOString().slice(0, 10)).toBe('2026-03-28');
    });

    it('reads a Date in a timestamp column as an ISO instant', () => {
      const row = [...ROWS.Imports];
      row[2] = new Date('2026-04-02T18:00:00.000Z');
      expect(Sheets.rowToObject('Imports', row, fmtDate).importedAt).toBe('2026-04-02T18:00:00.000Z');
    });
  });

  it('treats a short row as empty trailing cells', () => {
    expect(Sheets.rowToObject('Users', ['a@example.com'], fmtDate)).toEqual({
      email: 'a@example.com', displayName: '', role: '', color: '', active: false,
    });
  });

  it('reads an empty amount as null and writes null back as empty', () => {
    const row = [...ROWS.Budgets];
    row[2] = '';
    const budget = Sheets.rowToObject('Budgets', row, fmtDate);
    expect(budget.amountCents).toBeNull();
    expect(Sheets.objectToRow('Budgets', budget)[2]).toBe('');
  });

  it('refuses an amount cell that is not a number', () => {
    const row = [...ROWS.Transactions];
    row[3] = 'twelve';
    expect(() => Sheets.rowToObject('Transactions', row, fmtDate)).toThrow(/Transactions\.amount/);
  });

  it('refuses to write an amount that is not integer cents', () => {
    const tx = Sheets.rowToObject('Transactions', ROWS.Transactions, fmtDate);
    expect(() => Sheets.objectToRow('Transactions', { ...tx, amountCents: 12.5 })).toThrow(/amountCents/);
  });

  it('rejects an unknown tab', () => {
    expect(() => Sheets.rowToObject('Recurring', [], fmtDate)).toThrow(/Unknown tab/);
  });
});

describe('findUserByEmail', () => {
  const users = [
    ['Owner@Example.com', 'Owner', 'owner', '#0f766e', 'TRUE'],
    ['member@example.com', 'Member', 'member', '#1d4ed8', 'no'],
  ].map((row) => Sheets.rowToObject('Users', row, fmtDate));

  it('matches regardless of case and surrounding spaces', () => {
    expect(Sheets.findUserByEmail(users, '  owner@EXAMPLE.com ')).toMatchObject({ displayName: 'Owner', active: true });
  });

  it('returns an inactive user with active false, so the router can refuse it', () => {
    expect(Sheets.findUserByEmail(users, 'member@example.com')).toMatchObject({ active: false });
  });

  it('treats active as true only for true, "TRUE" or "true", even on raw objects', () => {
    const raw = [{ email: 'a@x', active: 'yes' }, { email: 'b@x', active: 'true' }];
    expect(Sheets.findUserByEmail(raw, 'a@x').active).toBe(false);
    expect(Sheets.findUserByEmail(raw, 'b@x').active).toBe(true);
  });

  it('prefers the active row when one email has several rows', () => {
    const rows = [
      { email: 'a@x', displayName: 'Old', active: false },
      { email: 'A@x', displayName: 'New', active: 'TRUE' },
    ];
    expect(Sheets.findUserByEmail(rows, 'a@x')).toMatchObject({ displayName: 'New', active: true });
  });

  it('returns null for an unknown or empty email', () => {
    expect(Sheets.findUserByEmail(users, 'stranger@example.com')).toBeNull();
    expect(Sheets.findUserByEmail([...users, { email: '', active: true }], '')).toBeNull();
  });
});

describe('seedData', () => {
  const { categories, settings } = Sheets.seedData();
  const names = (type) => categories.filter((c) => c.type === type).map((c) => c.name);

  it('seeds the spec categories in order', () => {
    expect(names('expense')).toEqual([
      'Food', 'Groceries', 'Clothes', 'Cosmetic', 'Sports', 'Medical', 'Education', 'Electric bill', 'Transportation',
      'Mobile Partner 1', 'Rent', 'Mobile Partner 2', 'Car fuel', 'Broadband', 'Bank Charges', 'EMI', 'Repairs',
    ]);
    expect(names('income')).toEqual(['Salary', 'Pocket money', 'Bonus', 'Side job', 'Investment', 'Extra', 'Refund']);
  });

  it('gives each category a stable, unique slug id, an icon and a colour', () => {
    expect(categories.find((c) => c.name === 'Electric bill').id).toBe('electric-bill');
    expect(categories.find((c) => c.name === 'Bank Charges').id).toBe('bank-charges');
    expect(new Set(categories.map((c) => c.id)).size).toBe(categories.length);
    for (const c of categories) {
      expect(c.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(c.icon).not.toBe('');
      expect(c.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(c.archived).toBe(false);
    }
  });

  it('orders categories within each type from 0', () => {
    expect(categories.filter((c) => c.type === 'income').map((c) => c.order)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('seeds the settings: EUR, de-DE, Monday, opening balance 0', () => {
    expect(settings).toEqual({ currency: 'EUR', locale: 'de-DE', weekStart: 1, openingBalanceCents: 0, importProfiles: '' });
  });

  it('produces rows that the mapping accepts', () => {
    for (const c of categories) expect(Sheets.rowToObject('Categories', Sheets.objectToRow('Categories', c), fmtDate)).toEqual(c);
  });
});

// An in-memory store with the shape SheetsRepo.store() returns. It records every read.
function memoryStore(tabs) {
  const data = Object.fromEntries(Object.entries(tabs).map(([tab, rows]) => [tab, [Sheets.HEADERS[tab], ...rows]]));
  const reads = [];
  return {
    data,
    reads,
    lastRow: (tab) => data[tab].length,
    read: (tab, row, col, numRows, numCols) => {
      reads.push({ tab, row, col, numRows, numCols });
      return data[tab].slice(row - 1, row - 1 + numRows).map((r) => r.slice(col - 1, col - 1 + numCols));
    },
    write: (tab, row, col, values) => {
      values.forEach((v, i) => {
        const target = data[tab][row - 1 + i] ?? [];
        target.splice(col - 1, v.length, ...v);
        data[tab][row - 1 + i] = target;
      });
    },
  };
}

describe('makeRepo', () => {
  const tx = (n, overrides = {}) => ({
    ...Sheets.rowToObject('Transactions', ROWS.Transactions, fmtDate),
    id: `tx-${n}`,
    date: `2026-03-${String(n).padStart(2, '0')}`,
    amountCents: n * 100,
    ...overrides,
  });
  const setup = (txs) => {
    const store = memoryStore({ Transactions: txs.map((t) => Sheets.objectToRow('Transactions', t)), Users: [] });
    return { store, repo: Sheets.makeRepo(store, fmtDate) };
  };

  it('readColumns returns the same rows as a full read, touching only the requested columns', () => {
    const txs = [tx(1), tx(2, { deleted: true }), tx(3)];
    const { store, repo } = setup(txs);
    const pred = (p) => !p.deleted;
    const partial = repo.readColumns('Transactions', ['id', 'date', 'deleted'], pred);

    expect(partial).toEqual([
      { rowIndex: 2, id: 'tx-1', date: '2026-03-01', deleted: false },
      { rowIndex: 4, id: 'tx-3', date: '2026-03-03', deleted: false },
    ]);
    // id and date are adjacent (columns 1-2), deleted is column 16: two narrow reads, no full-width read.
    expect(store.reads).toEqual([
      { tab: 'Transactions', row: 2, col: 1, numRows: 3, numCols: 2 },
      { tab: 'Transactions', row: 2, col: 16, numRows: 3, numCols: 1 },
    ]);

    const full = repo.readRows('Transactions', [2, 3, 4]);
    expect(full.filter(pred).map(({ id, date, deleted }) => ({ id, date, deleted }))).toEqual(
      partial.map(({ id, date, deleted }) => ({ id, date, deleted })),
    );
  });

  it('readColumns maps the amount column to amountCents', () => {
    const { repo } = setup([tx(7)]);
    expect(repo.readColumns('Transactions', ['amount'])).toEqual([{ rowIndex: 2, amountCents: 700 }]);
  });

  it('readColumns on a tab with only a header returns nothing and reads nothing', () => {
    const { store, repo } = setup([]);
    expect(repo.readColumns('Transactions', ['id'])).toEqual([]);
    expect(store.reads).toEqual([]);
  });

  it('readColumns rejects an unknown column', () => {
    const { repo } = setup([tx(1)]);
    expect(() => repo.readColumns('Transactions', ['amountCents'])).toThrow(/Unknown column Transactions\.amountCents/);
  });

  // One Sheets call costs far more than a few extra rows, so near neighbours share a read.
  it('readRows returns rows in the order asked, reading nearby rows in one range', () => {
    const { store, repo } = setup([tx(1), tx(2), tx(3), tx(4)]);
    expect(repo.readRows('Transactions', [5, 2, 3]).map((t) => t.id)).toEqual(['tx-4', 'tx-1', 'tx-2']);
    expect(store.reads).toEqual([{ tab: 'Transactions', row: 2, col: 1, numRows: 4, numCols: 16 }]);
  });

  it('readRows does not read across a large gap', () => {
    const { store, repo } = setup(Array.from({ length: 1200 }, (_, i) => tx(1, { id: `tx-${i}` })));
    expect(repo.readRows('Transactions', [2, 502, 1003]).map((t) => t.id)).toEqual(['tx-0', 'tx-500', 'tx-1001']);
    expect(store.reads.map((r) => [r.row, r.numRows])).toEqual([
      [2, 501],
      [1003, 1],
    ]);
  });

  it('readRows does not choke on a bad cell in a row it was not asked for', () => {
    const { store, repo } = setup([tx(1), tx(2), tx(3)]);
    store.data.Transactions[2][3] = '12,50 EUR';
    expect(repo.readRows('Transactions', [2, 4]).map((t) => t.id)).toEqual(['tx-1', 'tx-3']);
  });

  it('readRows asks the store for the last row once, however many rows it reads', () => {
    const { store, repo } = setup(Array.from({ length: 120 }, (_, i) => tx(i + 1)));
    let lastRowCalls = 0;
    const lastRow = store.lastRow;
    store.lastRow = (tab) => {
      lastRowCalls += 1;
      return lastRow(tab);
    };
    repo.readRows('Transactions', Array.from({ length: 100 }, (_, i) => i + 10));
    expect(lastRowCalls).toBe(1);
  });

  it('readRows refuses the header row and rows past the end', () => {
    const { repo } = setup([tx(1)]);
    expect(() => repo.readRows('Transactions', [1])).toThrow(/row 1/);
    expect(() => repo.readRows('Transactions', [3])).toThrow(/row 3/);
  });

  it('append writes all objects in one call, after the last row', () => {
    const { store, repo } = setup([tx(1)]);
    const writes = [];
    const write = store.write;
    store.write = (...args) => {
      writes.push(args.slice(0, 3));
      write(...args);
    };
    repo.append('Transactions', [tx(2), tx(3)]);
    expect(writes).toEqual([['Transactions', 3, 1]]);
    expect(repo.readColumns('Transactions', ['id']).map((p) => p.id)).toEqual(['tx-1', 'tx-2', 'tx-3']);
  });

  it('append with nothing to add writes nothing', () => {
    const { store, repo } = setup([tx(1)]);
    store.write = () => {
      throw new Error('should not write');
    };
    expect(() => repo.append('Transactions', [])).not.toThrow();
  });

  it('updateRow replaces one row and refuses the header row', () => {
    const { repo } = setup([tx(1), tx(2)]);
    repo.updateRow('Transactions', 3, tx(2, { note: 'edited' }));
    expect(repo.readRows('Transactions', [3])[0].note).toBe('edited');
    expect(repo.readRows('Transactions', [2])[0].note).toBe('LIDL Berlin');
    expect(() => repo.updateRow('Transactions', 1, tx(9))).toThrow(/row 1/);
  });

  // Undoing an import changes hundreds of neighbouring rows: one write each would take too long.
  it('updateRows writes neighbouring rows in one call and leaves the others alone', () => {
    const { store, repo } = setup([tx(1), tx(2), tx(3), tx(4), tx(5)]);
    const writes = [];
    const write = store.write;
    store.write = (tab, row, col, values) => {
      writes.push([row, values.length]);
      write(tab, row, col, values);
    };
    const edit = (rowIndex, n) => ({ rowIndex, obj: tx(n, { note: 'edited' }) });
    repo.updateRows('Transactions', [edit(6, 5), edit(3, 2), edit(2, 1)]);
    expect(writes).toEqual([[2, 2], [6, 1]]);
    expect(repo.readRows('Transactions', [2, 3, 4, 5, 6]).map((t) => t.note)).toEqual([
      'edited', 'edited', 'LIDL Berlin', 'LIDL Berlin', 'edited',
    ]);
    expect(() => repo.updateRows('Transactions', [edit(1, 9)])).toThrow(/row 1/);
  });

  it('findRowById returns the row and its index, or null', () => {
    const { repo } = setup([tx(1), tx(2)]);
    expect(repo.findRowById('Transactions', 'tx-2')).toEqual({ rowIndex: 3, obj: tx(2) });
    expect(repo.findRowById('Transactions', 'missing')).toBeNull();
  });

  it('findRowById refuses a tab without an id column', () => {
    const { repo } = setup([]);
    expect(() => repo.findRowById('Users', 'x')).toThrow(/no id column/);
  });
});
