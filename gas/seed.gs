// One-off setup functions, run by hand from the Apps Script editor (docs/setup.md).
// They are top-level functions, not a module const, so they appear in the editor's Run menu.

// Creates any missing tab with a frozen header row, formats the text columns as plain text and
// seeds Categories and Settings when they are empty. Safe to run again: it never overwrites data.
function seedSheet() {
  const spreadsheet = SpreadsheetApp.getActive();
  const repo = Sheets.makeRepo(SheetsRepo.store(spreadsheet), sheetDateFormatter_(spreadsheet));
  const { categories, settings } = Sheets.seedData();

  for (const tab of Object.keys(Sheets.HEADERS)) {
    const headers = Sheets.HEADERS[tab];
    const sheet = spreadsheet.getSheetByName(tab) || spreadsheet.insertSheet(tab);

    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    } else {
      const found = sheet.getRange(1, 1, 1, headers.length).getValues()[0].map(String);
      // Headings missing only at the end belong to columns added since the Sheet was set up.
      const named = found.indexOf('');
      if (named > 0 && found.join('|') === headers.map((h, i) => (i < named ? h : '')).join('|')) {
        sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
      } else if (found.join('|') !== headers.join('|')) {
        throw new Error(`The ${tab} tab has a different header row. Expected: ${headers.join(', ')}. Found: ${found.join(', ')}`);
      }
    }
    sheet.setFrozenRows(1);
    // Plain text stops Sheets turning "2026-03-01" into a date or a hash such as "1e5" into a number.
    for (const header of Sheets.textColumns(tab)) {
      sheet.getRange(1, headers.indexOf(header) + 1, sheet.getMaxRows(), 1).setNumberFormat('@');
    }
  }

  if (spreadsheet.getSheetByName('Categories').getLastRow() === 1) repo.append('Categories', categories);
  if (spreadsheet.getSheetByName('Settings').getLastRow() === 1) repo.append('Settings', [settings]);

  // A new spreadsheet starts with one empty sheet ("Sheet1", or "Tabellenblatt1" in German).
  for (const sheet of spreadsheet.getSheets()) {
    const ours = Object.prototype.hasOwnProperty.call(Sheets.HEADERS, sheet.getName());
    if (!ours && sheet.getLastRow() === 0 && sheet.getLastColumn() === 0) spreadsheet.deleteSheet(sheet);
  }
  console.log('seedSheet: done. Now add your own row to the Users tab (see docs/setup.md).');
}

// Writes one throwaway Transactions row holding values Sheets likes to convert (a date, a
// formula-like note, a hash that looks like a number), reads it back, deletes it and reports
// each field. Run it once on the freshly seeded, still empty Sheet (docs/setup.md).
function checkSheetRoundTrip() {
  const spreadsheet = SpreadsheetApp.getActive();
  const sheet = spreadsheet.getSheetByName('Transactions');
  if (!sheet || sheet.getLastRow() !== 1) {
    throw new Error('checkSheetRoundTrip needs the empty Transactions tab of a freshly seeded Sheet.');
  }
  const probe = {
    id: 'roundtrip-check', date: '2026-03-01', type: 'expense', amountCents: 123456, category: 'groceries',
    note: '=1+1', account: "'=x", source: 'manual', createdBy: 'check@example.com', createdByName: '+1+1',
    updatedBy: 'check@example.com', importBatchId: '', hash: '1e5', createdAt: '2026-03-01T09:15:00.000Z',
    updatedAt: '2026-03-01T09:15:00.000Z', deleted: false,
  };
  const written = Sheets.objectToRow('Transactions', probe);
  const repo = Sheets.makeRepo(SheetsRepo.store(spreadsheet), sheetDateFormatter_(spreadsheet));

  repo.append('Transactions', [probe]);
  let raw;
  let back;
  try {
    raw = sheet.getRange(2, 1, 1, written.length).getValues()[0];
    back = repo.readRows('Transactions', [2])[0];
  } finally {
    sheet.deleteRow(2);
  }

  // A field passes when Sheets stored exactly what was written and it reads back unchanged.
  const fields = Object.keys(probe).map((field, i) => ({
    field,
    sent: probe[field],
    stored: raw[i] instanceof Date ? `Date ${raw[i]}` : raw[i],
    ok: raw[i] === written[i] && back[field] === probe[field],
  }));
  const ok = fields.every((f) => f.ok);
  for (const f of fields) console.log(`${f.ok ? 'ok  ' : 'FAIL'} ${f.field}: sent ${JSON.stringify(f.sent)}, stored ${JSON.stringify(f.stored)}`);
  console.log(ok ? 'checkSheetRoundTrip: every field kept.' : 'checkSheetRoundTrip: some fields changed, see FAIL lines.');
  return { ok, fields };
}

// Run in a COPY of the Sheet whose name contains "benchmark" (File → Make a copy copies this
// script too). Fills the copy's empty Transactions tab with `rows` synthetic rows (50,000 by
// default) through the repository, so the sheet grows the way the real one will, then logs how
// long readColumns(id, date, deleted) takes and whether every date and hash cell stayed text.
// Keep the copy for task 2.2.
function benchmarkReadColumns(rows) {
  const count = rows || 50000;
  const spreadsheet = SpreadsheetApp.getActive();
  if (!/benchmark/i.test(spreadsheet.getName())) {
    throw new Error('Run benchmarkReadColumns in a copy of the Sheet whose name contains "benchmark", never in the real Sheet.');
  }
  const sheet = spreadsheet.getSheetByName('Transactions');
  if (!sheet || sheet.getLastRow() !== 1) {
    throw new Error('benchmarkReadColumns needs the empty Transactions tab of a seeded copy (run seedSheet in the copy first).');
  }
  const store = SheetsRepo.store(spreadsheet);
  const repo = Sheets.makeRepo(store, sheetDateFormatter_(spreadsheet));

  const start = Date.UTC(2023, 0, 1);
  const CHUNK = 5000;
  for (let first = 0; first < count; first += CHUNK) {
    const chunk = [];
    for (let i = first; i < Math.min(first + CHUNK, count); i++) {
      // ~35 a day, written out of date order as backdated and imported entries are.
      const date = new Date(start + Math.floor(((i * 7919) % count) / 35) * 86400000).toISOString().slice(0, 10);
      chunk.push({
        id: `bench-${i}`, date, type: i % 10 === 0 ? 'income' : 'expense', amountCents: 100 + ((i * 7919) % 20000),
        category: 'groceries', note: `Benchmark ${i}`, source: 'manual', createdBy: 'bench@example.com',
        createdByName: 'Bench', updatedBy: 'bench@example.com', hash: `${i}e1`, // number-like, so it must stay text
        createdAt: `${date}T12:00:00.000Z`, updatedAt: `${date}T12:00:00.000Z`, deleted: i % 50 === 0,
      });
    }
    repo.append('Transactions', chunk);
  }

  const t0 = Date.now();
  const found = repo.readColumns('Transactions', ['id', 'date', 'deleted']);
  const ms = Date.now() - t0;

  const headers = Sheets.HEADERS.Transactions;
  const isText = (col) =>
    store.read('Transactions', 2, headers.indexOf(col) + 1, count, 1).every((r) => typeof r[0] === 'string');
  const textKept = isText('date') && isText('hash');

  console.log(`benchmarkReadColumns: ${found.length} rows in ${ms} ms (target < 1000 ms).`);
  console.log(textKept ? 'Every date and hash cell stayed text.' : 'FAIL: some date or hash cells are no longer text.');
  return { ms, rows: found.length, textKept };
}

// Run in the benchmark copy, after benchmarkReadColumns has filled it. Logs how long one month of
// listTransactions takes. month is 'YYYY-MM'; the benchmark rows run from 2023-01 to late 2026.
function benchmarkListTransactions(month) {
  const spreadsheet = SpreadsheetApp.getActive();
  if (!/benchmark/i.test(spreadsheet.getName())) {
    throw new Error('Run benchmarkListTransactions in the benchmark copy of the Sheet, never in the real Sheet.');
  }
  const sheet = spreadsheet.getSheetByName('Transactions');
  if (!sheet || sheet.getLastRow() === 1) throw new Error('No rows yet: run benchmarkReadColumns first.');

  const wanted = month || '2025-06';
  const [year, number] = wanted.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const handlers = Transactions.makeTransactionHandlers({
    repo: Sheets.makeRepo(SheetsRepo.store(spreadsheet), sheetDateFormatter_(spreadsheet)),
    errors: Router.errors,
  });

  const t0 = Date.now();
  const found = handlers.listTransactions({ from: `${wanted}-01`, to: `${wanted}-${lastDay}` });
  const ms = Date.now() - t0;
  console.log(`benchmarkListTransactions: ${found.length} rows for ${wanted} in ${ms} ms (target < 2000 ms).`);
  return { ms, rows: found.length };
}
