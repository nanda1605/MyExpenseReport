// seedSheet() and SheetsRepo.store() against the fake spreadsheet. The real Sheet is still
// checked by hand (docs/setup.md): the fake only models what these tests rely on.
const { loadAppsScript, FakeSpreadsheet } = require('./test/appsScript.js');
const { Sheets } = require('./sheets.js');

const TABS = ['Transactions', 'Categories', 'Budgets', 'Rules', 'Imports', 'Users', 'Settings', 'Securities', 'ShareTrades'];

describe('seedSheet', () => {
  it('creates the seven tabs with a frozen header row and removes the empty default sheet', () => {
    const { call, spreadsheet } = loadAppsScript();
    call('seedSheet');
    expect(spreadsheet.getSheets().map((s) => s.getName())).toEqual(TABS);
    for (const tab of TABS) {
      const sheet = spreadsheet.getSheetByName(tab);
      expect(sheet.rows()[0]).toEqual(Sheets.HEADERS[tab]);
      expect(sheet.frozenRows).toBe(1);
    }
  });

  it('formats exactly the text columns as plain text', () => {
    const { call, spreadsheet } = loadAppsScript();
    call('seedSheet');
    for (const tab of TABS) {
      const headers = Sheets.HEADERS[tab];
      const plain = spreadsheet.getSheetByName(tab).columnsFormatted('@').map((col) => headers[col - 1]);
      expect(plain.sort()).toEqual([...Sheets.textColumns(tab)].sort());
    }
  });

  it('seeds the categories and settings once', () => {
    const { call, spreadsheet } = loadAppsScript();
    call('seedSheet');
    const { categories, settings } = Sheets.seedData();
    const read = (tab) => spreadsheet.getSheetByName(tab).rows().slice(1);
    expect(read('Categories').map((row) => Sheets.rowToObject('Categories', row, () => ''))).toEqual(categories);
    expect(read('Settings')).toEqual([Sheets.objectToRow('Settings', settings)]);
    expect(read('Users')).toEqual([]); // the owner row is added by hand

    call('seedSheet'); // running it again changes nothing
    expect(read('Categories')).toHaveLength(categories.length);
    expect(read('Settings')).toHaveLength(1);
  });

  it('keeps an existing tab with data and does not reseed it', () => {
    const spreadsheet = new FakeSpreadsheet();
    const categories = spreadsheet.insertSheet('Categories');
    categories.getRange(1, 1, 2, 7).setValues([Sheets.HEADERS.Categories, ['mine', 'Mine', 'expense', '⭐', '#000000', 0, false]]);
    loadAppsScript({ spreadsheet }).call('seedSheet');
    expect(categories.rows().slice(1).map((r) => r[0])).toEqual(['mine']);
  });

  // A column added at the end after the Sheet was first set up.
  it('adds the headings missing at the end of a tab and keeps its rows', () => {
    const spreadsheet = new FakeSpreadsheet();
    const old = Sheets.HEADERS.Imports.slice(0, -1);
    const imports = spreadsheet.insertSheet('Imports');
    imports.getRange(1, 1, 2, old.length).setValues([old, ['b1', 'a.csv', '', '', 1, 0, 'active', '']]);
    loadAppsScript({ spreadsheet }).call('seedSheet');
    expect(imports.rows()[0]).toEqual(Sheets.HEADERS.Imports);
    expect(imports.rows()[1][0]).toBe('b1');
  });

  it('refuses to touch a tab whose header row differs, and says which', () => {
    const spreadsheet = new FakeSpreadsheet();
    spreadsheet.insertSheet('Users').getRange(1, 1, 1, 3).setValues([['email', 'name', 'role']]);
    expect(() => loadAppsScript({ spreadsheet }).call('seedSheet')).toThrow(/Users.*header/);
  });

  it('keeps a default sheet that has content', () => {
    const spreadsheet = new FakeSpreadsheet('Expense Tracker', ['Notes']);
    spreadsheet.getSheetByName('Notes').getRange(1, 1).setValues([['keep me']]);
    loadAppsScript({ spreadsheet }).call('seedSheet');
    expect(spreadsheet.getSheetByName('Notes')).not.toBeNull();
  });
});

describe('SheetsRepo.store with the mapping, after seeding', () => {
  const tx = {
    id: 'tx-1', date: '2026-03-01', type: 'expense', amountCents: 1234, category: 'groceries', note: '=1+1',
    account: '', source: 'manual', createdBy: 'o@x', createdByName: 'O', updatedBy: 'o@x', importBatchId: '',
    hash: '1e5', createdAt: '2026-03-01T09:15:00.000Z', updatedAt: '2026-03-01T09:15:00.000Z', deleted: false,
  };

  function seededRepo() {
    const gas = loadAppsScript();
    gas.call('seedSheet');
    gas.run(`__repo = Sheets.makeRepo(SheetsRepo.store(SpreadsheetApp.getActive()), (d) => Utilities.formatDate(d, 'Europe/Berlin', 'yyyy-MM-dd'));`);
    return gas;
  }

  it('keeps dates, months and hash-like text as text', () => {
    const gas = seededRepo();
    gas.context.__tx = tx;
    gas.run(`__repo.append('Transactions', [__tx]); __repo.append('Budgets', [{ category: 'rent', month: '2026-03', amountCents: 90000 }]);`);
    const cells = gas.spreadsheet.getSheetByName('Transactions').rows()[1];
    expect(cells[1]).toBe('2026-03-01');
    expect(cells[12]).toBe('1e5');
    expect(gas.spreadsheet.getSheetByName('Budgets').rows()[1][1]).toBe('2026-03');
    expect(JSON.parse(JSON.stringify(gas.run(`__repo.findRowById('Transactions', 'tx-1')`)))).toEqual({ rowIndex: 2, obj: tx });
  });

  it('writes a column without disturbing the formulas of the rows in between', () => {
    const gas = seededRepo();
    const sheet = gas.spreadsheet.getSheetByName('Categories');
    const order = Sheets.HEADERS.Categories.indexOf('order') + 1;
    const text = Sheets.HEADERS.Categories.indexOf('name') + 1;
    sheet.getRange(3, order).setValues([['=1+1']]); // between the two rows written
    sheet.getRange(4, order).setValues([['=2+2']]); // one of them
    const name = sheet.getRange(3, text).getValues()[0][0];

    gas.run(`__repo.updateColumn('Categories', 'order', [{ rowIndex: 2, value: 7 }, { rowIndex: 4, value: 8 }]);`);

    expect(sheet.getRange(2, order, 3, 1).getFormulas()).toEqual([[''], ['=1+1'], ['']]);
    expect(sheet.getRange(2, order).getValues()[0][0]).toBe(7);
    expect(sheet.getRange(4, order).getValues()[0][0]).toBe(8);
    expect(sheet.getRange(3, text).getValues()[0][0]).toBe(name);
  });

  it('grows the sheet when an append goes past its last row', () => {
    const gas = seededRepo();
    const sheet = gas.spreadsheet.getSheetByName('Transactions');
    const before = sheet.getMaxRows();
    gas.context.__txs = Array.from({ length: before + 5 }, (_, i) => ({ ...tx, id: `tx-${i}` }));
    gas.run(`__repo.append('Transactions', __txs);`);
    expect(sheet.getMaxRows()).toBeGreaterThanOrEqual(before + 6);
    expect(sheet.getLastRow()).toBe(before + 6);
    expect(sheet.rows()[before + 5][1]).toBe('2026-03-01'); // new rows are plain text too
  });

  it('names the missing tab', () => {
    const gas = loadAppsScript();
    expect(() => gas.run(`SheetsRepo.store(SpreadsheetApp.getActive()).lastRow('Transactions')`)).toThrow(/Transactions/);
  });
});

describe('checkSheetRoundTrip', () => {
  it('reports every field as kept on a seeded Sheet, and leaves no row behind', () => {
    const gas = loadAppsScript();
    gas.call('seedSheet');
    const report = gas.call('checkSheetRoundTrip');
    expect(report.ok).toBe(true);
    expect(report.fields.filter((f) => !f.ok)).toEqual([]);
    expect(report.fields.map((f) => f.field)).toEqual(expect.arrayContaining(['date', 'note', 'hash', 'amountCents']));
    expect(gas.spreadsheet.getSheetByName('Transactions').getLastRow()).toBe(1);
  });

  it('reports the fields Sheets changed when the columns are not plain text', () => {
    const gas = loadAppsScript();
    gas.call('seedSheet');
    gas.spreadsheet.getSheetByName('Transactions').formats.clear(); // as if formatting was lost
    const report = gas.call('checkSheetRoundTrip');
    expect(report.ok).toBe(false);
    expect(report.fields.filter((f) => !f.ok).map((f) => f.field)).toEqual(['date', 'hash']);
    expect(gas.spreadsheet.getSheetByName('Transactions').getLastRow()).toBe(1);
  });

  it('refuses to run once the Transactions tab has data', () => {
    const gas = loadAppsScript();
    gas.call('seedSheet');
    gas.spreadsheet.getSheetByName('Transactions').getRange(2, 1).setValues([['real-row']]);
    expect(() => gas.call('checkSheetRoundTrip')).toThrow(/empty Transactions tab/);
  });
});

describe('benchmarkReadColumns', () => {
  function benchmarkCopy(name = 'Copy of Expense Tracker benchmark') {
    const gas = loadAppsScript({ spreadsheet: new FakeSpreadsheet(name) });
    gas.call('seedSheet');
    return gas;
  }

  it('fills the Transactions tab of a benchmark copy through the repository and times readColumns', () => {
    const gas = benchmarkCopy();
    const result = gas.call('benchmarkReadColumns', 1200); // more than the 1,000 rows a new sheet has
    expect(typeof result.ms).toBe('number');
    expect(result.rows).toBe(1200);
    expect(result.textKept).toBe(true);
    const sheet = gas.spreadsheet.getSheetByName('Transactions');
    expect(sheet.getLastRow()).toBe(1201);
    expect(typeof sheet.rows()[1200][12]).toBe('string'); // the hash of the last row
    expect(gas.created).toEqual([]); // it creates no spreadsheet
  });

  it('reports text not kept when new rows lose the plain-text format', () => {
    const gas = benchmarkCopy();
    gas.run(`SheetsRepo.store = ((real) => (ss) => {
      const store = real(ss);
      return { ...store, write: (tab, row, col, values) => {
        const sheet = ss.getSheetByName(tab);
        const missing = row + values.length - 1 - sheet.getMaxRows();
        if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing); // no format copy
        sheet.getRange(row, col, values.length, values[0].length).setValues(values);
      } };
    })(SheetsRepo.store);`);
    expect(gas.call('benchmarkReadColumns', 1200).textKept).toBe(false);
  });

  it('refuses to run in a spreadsheet whose name does not contain "benchmark"', () => {
    const gas = benchmarkCopy('Expense Tracker');
    expect(() => gas.call('benchmarkReadColumns', 10)).toThrow(/benchmark/);
    expect(gas.spreadsheet.getSheetByName('Transactions').getLastRow()).toBe(1);
  });

  it('refuses to run when the Transactions tab already has data', () => {
    const gas = benchmarkCopy();
    gas.spreadsheet.getSheetByName('Transactions').getRange(2, 1).setValues([['real-row']]);
    expect(() => gas.call('benchmarkReadColumns', 10)).toThrow(/empty Transactions tab/);
  });
});

describe('benchmarkListTransactions', () => {
  function copy(name = 'Expense Tracker benchmark') {
    const gas = loadAppsScript({ spreadsheet: new FakeSpreadsheet(name) });
    gas.call('seedSheet');
    return gas;
  }

  it('times one month of listTransactions over the benchmark rows', () => {
    const gas = copy();
    gas.call('benchmarkReadColumns', 1200); // 35 a day from 2023-01-01, one in 50 deleted
    const result = gas.call('benchmarkListTransactions', '2023-01');
    expect(typeof result.ms).toBe('number');
    const january = Array.from({ length: 1200 }, (_, i) => i).filter((i) => (i * 7919) % 1200 < 31 * 35 && i % 50 !== 0);
    expect(result.rows).toBe(january.length);
  });

  // Backdated and imported entries scatter a month over the tab; rows in date order would hide that.
  it('writes the benchmark dates out of order', () => {
    const gas = copy();
    gas.call('benchmarkReadColumns', 1200);
    const dates = gas.spreadsheet.getSheetByName('Transactions').rows().slice(1).map((r) => r[1]);
    expect(dates).not.toEqual([...dates].sort());
  });

  it('refuses to run without benchmark rows, or outside a benchmark copy', () => {
    expect(() => copy().call('benchmarkListTransactions')).toThrow(/benchmarkReadColumns/);
    expect(() => copy('Expense Tracker').call('benchmarkListTransactions')).toThrow(/benchmark/);
  });
});

describe('permissions', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { pushedFiles } = require('./test/appsScript.js');
  const sources = pushedFiles().map((f) => [f, fs.readFileSync(path.join(__dirname, f), 'utf8')]);

  it('limits spreadsheet access to the Sheet the script is bound to', () => {
    expect(sources.some(([, src]) => src.includes('@OnlyCurrentDoc'))).toBe(true);
  });

  it('never opens or creates another spreadsheet or Drive file', () => {
    const offenders = sources.filter(([, src]) => /SpreadsheetApp\.(create|open\w*)\(|DriveApp\./.test(src)).map(([f]) => f);
    expect(offenders).toEqual([]);
  });
});
