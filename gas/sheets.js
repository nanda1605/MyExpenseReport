// The Sheet schema, row <-> object mapping and the repository logic. Pure: no Apps Script
// services. SheetsRepo (sheetsRepo.gs) supplies the store; Code.gs does the wiring.
const Sheets = (() => {
  // Column types:
  //   text     string; stored in a plain-text column so Sheets never converts it
  //   date     'YYYY-MM-DD' text; a Date cell (Sheets auto-conversion) is read back via fmtDate
  //   instant  ISO date-time text; a Date cell is read back with toISOString()
  //   cents    decimal number in the Sheet, integer cents in the object (key gets a Cents suffix)
  //   int      number
  //   decimal  number with fractions, such as a share quantity
  //   quote    a price a formula fills in: a number above 0, or null whatever else the cell says
  //   bool     TRUE/FALSE; only true, 'TRUE' and 'true' read as true
  const SCHEMA = {
    Transactions: [
      ['id', 'text'], ['date', 'date'], ['type', 'text'], ['amount', 'cents'], ['category', 'text'],
      ['note', 'text'], ['account', 'text'], ['source', 'text'], ['createdBy', 'text'], ['createdByName', 'text'],
      ['updatedBy', 'text'], ['importBatchId', 'text'], ['hash', 'text'], ['createdAt', 'instant'],
      ['updatedAt', 'instant'], ['deleted', 'bool'],
    ],
    Categories: [
      ['id', 'text'], ['name', 'text'], ['type', 'text'], ['icon', 'text'], ['color', 'text'], ['order', 'int'],
      ['archived', 'bool'],
    ],
    Budgets: [['category', 'text'], ['month', 'text'], ['amount', 'cents']],
    Rules: [['pattern', 'text'], ['category', 'text'], ['order', 'int'], ['isRegex', 'bool'], ['id', 'text'], ['deleted', 'bool']],
    Imports: [
      ['batchId', 'text'], ['filename', 'text'], ['importedAt', 'instant'], ['importedBy', 'text'],
      ['rowCount', 'int'], ['skippedDuplicates', 'int'], ['status', 'text'], ['undoneAt', 'instant'], ['requestHash', 'text'],
    ],
    Users: [['email', 'text'], ['displayName', 'text'], ['role', 'text'], ['color', 'text'], ['active', 'bool']],
    Settings: [
      ['currency', 'text'], ['locale', 'text'], ['weekStart', 'int'], ['openingBalanceCents', 'int'],
      ['importProfiles', 'text'],
    ],
    Securities: [
      ['id', 'text'], ['name', 'text'], ['type', 'text'], ['ticker', 'text'], ['currency', 'text'],
      ['manualPrice', 'decimal'], ['quote', 'quote'], ['deleted', 'bool'],
    ],
    ShareTrades: [
      ['id', 'text'], ['date', 'date'], ['securityId', 'text'], ['kind', 'text'], ['quantity', 'decimal'],
      ['price', 'decimal'], ['fee', 'cents'], ['total', 'cents'], ['account', 'text'], ['createdBy', 'text'],
      ['createdAt', 'instant'], ['updatedAt', 'instant'], ['deleted', 'bool'],
    ],
  };

  const TEXT_TYPES = ['text', 'date', 'instant'];
  const keyOf = (header, type) => (type === 'cents' ? `${header}Cents` : header);

  const HEADERS = {};
  const COLUMNS = {}; // tab -> [{header, key, type}]
  for (const tab of Object.keys(SCHEMA)) {
    HEADERS[tab] = SCHEMA[tab].map(([header]) => header);
    COLUMNS[tab] = SCHEMA[tab].map(([header, type]) => ({ header, key: keyOf(header, type), type }));
  }

  function columns(tab) {
    if (!Object.prototype.hasOwnProperty.call(COLUMNS, tab)) throw new Error(`Unknown tab ${tab}`);
    return COLUMNS[tab];
  }

  function textColumns(tab) {
    return columns(tab).filter((c) => TEXT_TYPES.includes(c.type)).map((c) => c.header);
  }

  const isDate = (v) => Object.prototype.toString.call(v) === '[object Date]';

  function toBool(cell) {
    return cell === true || cell === 'TRUE' || cell === 'true';
  }

  function readNumber(tab, col, cell) {
    if (cell === '' || cell === null || cell === undefined) return null;
    const n = typeof cell === 'number' ? cell : /^-?\d+(\.\d+)?$/.test(String(cell).trim()) ? Number(cell) : NaN;
    if (!Number.isFinite(n)) throw new Error(`${tab}.${col.header} is not a number`);
    return n;
  }

  function readCell(tab, col, cell, fmtDate) {
    switch (col.type) {
      case 'bool':
        return toBool(cell);
      case 'int': {
        const n = readNumber(tab, col, cell);
        return n === null ? null : Math.round(n);
      }
      case 'cents': {
        const n = readNumber(tab, col, cell);
        if (n === null) return null;
        const cents = Math.round(n * 100);
        return cents === 0 ? 0 : cents;
      }
      case 'decimal':
        return readNumber(tab, col, cell);
      case 'quote':
        // "#N/A" and "Loading..." mean no price, and must not fail the whole read.
        return typeof cell === 'number' && Number.isFinite(cell) && cell > 0 ? cell : null;
      case 'instant':
        return isDate(cell) ? cell.toISOString() : cell === null || cell === undefined ? '' : String(cell);
      default: // text, date
        if (isDate(cell)) return fmtDate(cell);
        return cell === null || cell === undefined ? '' : String(cell);
    }
  }

  function writeCell(tab, col, value) {
    if (value === null || value === undefined) return col.type === 'bool' ? false : '';
    switch (col.type) {
      case 'bool':
        return value === true;
      case 'cents':
        if (!Number.isSafeInteger(value)) throw new Error(`${tab}.${col.key} must be integer cents`);
        return value / 100;
      case 'int':
      case 'decimal':
      case 'quote':
        if (!Number.isFinite(value)) throw new Error(`${tab}.${col.key} must be a number`);
        return value;
      default:
        return String(value);
    }
  }

  function rowToObject(tab, row, fmtDate) {
    const obj = {};
    columns(tab).forEach((col, i) => {
      obj[col.key] = readCell(tab, col, i < row.length ? row[i] : '', fmtDate);
    });
    return obj;
  }

  function objectToRow(tab, obj) {
    return columns(tab).map((col) => writeCell(tab, col, obj[col.key]));
  }

  const normaliseEmail = (email) => String(email === null || email === undefined ? '' : email).trim().toLowerCase();

  // rows: Users objects. Users has no id column; it is keyed by email, case-insensitively.
  // If one email has several rows (edited by hand), an active row wins over an inactive one.
  function findUserByEmail(rows, email) {
    const wanted = normaliseEmail(email);
    if (wanted === '') return null;
    const matches = rows.filter((u) => normaliseEmail(u.email) === wanted);
    const user = matches.find((u) => toBool(u.active)) || matches[0];
    return user ? { ...user, active: toBool(user.active) } : null;
  }

  // ---- Seed data -------------------------------------------------------------------------

  const SEED_CATEGORIES = {
    expense: [
      ['Food', '🍽️'], ['Groceries', '🛒'], ['Clothes', '👕'], ['Cosmetic', '💄'], ['Sports', '⚽'],
      ['Medical', '💊'], ['Education', '🎓'], ['Electric bill', '💡'], ['Transportation', '🚌'],
      ['Mobile Partner 1', '📱'], ['Rent', '🏠'], ['Mobile Partner 2', '📱'], ['Car fuel', '⛽'], ['Broadband', '🌐'],
      ['Bank Charges', '🏦'], ['EMI', '💳'], ['Repairs', '🔧'],
    ],
    income: [
      ['Salary', '💼'], ['Pocket money', '👛'], ['Bonus', '🎁'], ['Side job', '🛠️'], ['Investment', '📈'],
      ['Extra', '➕'], ['Refund', '↩️'],
    ],
  };
  const PALETTE = ['#b91c1c', '#c2410c', '#a16207', '#15803d', '#0f766e', '#0369a1', '#1d4ed8', '#6d28d9', '#a21caf', '#be123c'];

  const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  function seedData() {
    const categories = [];
    for (const type of ['expense', 'income']) {
      SEED_CATEGORIES[type].forEach(([name, icon], order) => {
        categories.push({ id: slug(name), name, type, icon, color: PALETTE[categories.length % PALETTE.length], order, archived: false });
      });
    }
    const settings = { currency: 'EUR', locale: 'de-DE', weekStart: 1, openingBalanceCents: 0, importProfiles: '' };
    return { categories, settings };
  }

  // ---- Repository --------------------------------------------------------------------------

  // Splits sorted, distinct numbers into runs of consecutive values: [1,2,5] -> [[1,2],[5]].
  function runs(numbers) {
    const out = [];
    for (const n of numbers) {
      const last = out[out.length - 1];
      if (last && n === last[last.length - 1] + 1) last.push(n);
      else out.push([n]);
    }
    return out;
  }

  // Rows this close together are fetched in one read, skipped rows included: a Sheets call costs
  // far more than the extra cells.
  const MAX_READ_GAP = 500;

  // Sorted, distinct row numbers -> [[first, last]] spans to read.
  function spans(numbers) {
    const out = [];
    for (const n of numbers) {
      const span = out[out.length - 1];
      if (span && n - span[1] <= MAX_READ_GAP) span[1] = n;
      else out.push([n, n]);
    }
    return out;
  }

  // store: {lastRow(tab), read(tab, row, col, numRows, numCols) -> values[][], write(tab, row, col, values, formulas?),
  //          formulas(tab, row, col, numRows, numCols) -> string[][]}
  // Rows and columns are 1-based Sheet positions; row 1 is the header, so data starts at row 2.
  function makeRepo(store, fmtDate) {
    function lastDataRow(tab) {
      return Math.max(1, store.lastRow(tab));
    }

    // last: lastDataRow(tab), passed in so a caller checking many rows asks the Sheet once.
    function checkRow(tab, rowIndex, last) {
      if (!Number.isInteger(rowIndex) || rowIndex < 2 || rowIndex > last) {
        throw new Error(`${tab} has no data at row ${rowIndex}`);
      }
    }

    // Reads only the named columns, one range per run of adjacent columns.
    // Returns [{rowIndex, ...values keyed like rowToObject}] for the rows pred accepts.
    function readColumns(tab, cols, pred) {
      const all = columns(tab);
      const picked = cols.map((header) => {
        const i = all.findIndex((c) => c.header === header);
        if (i < 0) throw new Error(`Unknown column ${tab}.${header}`);
        return i;
      });
      const numRows = lastDataRow(tab) - 1;
      if (numRows === 0) return [];

      const cells = {}; // column index -> cell values, top to bottom
      for (const run of runs([...new Set(picked)].sort((a, b) => a - b))) {
        const block = store.read(tab, 2, run[0] + 1, numRows, run.length);
        run.forEach((colIndex, j) => {
          cells[colIndex] = block.map((r) => r[j]);
        });
      }

      const out = [];
      for (let r = 0; r < numRows; r++) {
        const partial = { rowIndex: r + 2 };
        for (const i of picked) partial[all[i].key] = readCell(tab, all[i], cells[i][r], fmtDate);
        if (!pred || pred(partial)) out.push(partial);
      }
      return out;
    }

    // Full rows for the given Sheet row numbers, in the order given.
    function readRows(tab, rowIndices) {
      const last = lastDataRow(tab);
      rowIndices.forEach((i) => checkRow(tab, i, last));
      const width = columns(tab).length;
      const byRow = new Map();
      const wanted = [...new Set(rowIndices)].sort((a, b) => a - b);
      for (const [first, end] of spans(wanted)) {
        const block = store.read(tab, first, 1, end - first + 1, width);
        // Only the rows asked for are converted, so a bad cell elsewhere cannot fail this read.
        for (const i of wanted) {
          if (i >= first && i <= end) byRow.set(i, rowToObject(tab, block[i - first], fmtDate));
        }
      }
      return rowIndices.map((i) => byRow.get(i));
    }

    // Appends all objects in one write. Callers hold the lock (task 2.2).
    function append(tab, objs) {
      if (objs.length === 0) return;
      store.write(tab, lastDataRow(tab) + 1, 1, objs.map((o) => objectToRow(tab, o)));
    }

    function updateRow(tab, rowIndex, obj) {
      checkRow(tab, rowIndex, lastDataRow(tab));
      store.write(tab, rowIndex, 1, [objectToRow(tab, obj)]);
    }

    // Changes: [{rowIndex, obj}]. Neighbouring rows are written together.
    function updateRows(tab, changes) {
      const last = lastDataRow(tab);
      const byRow = new Map(changes.map(({ rowIndex, obj }) => [rowIndex, obj]));
      const wanted = [...byRow.keys()].sort((a, b) => a - b);
      // All checked first, so that a wrong row number writes nothing.
      wanted.forEach((i) => checkRow(tab, i, last));
      for (const run of runs(wanted)) {
        store.write(tab, run[0], 1, run.map((i) => objectToRow(tab, byRow.get(i))));
      }
    }

    function findRowById(tab, id) {
      if (!HEADERS[tab] || !HEADERS[tab].includes('id')) throw new Error(`${tab} has no id column`);
      const hit = readColumns(tab, ['id'], (p) => p.id === id)[0];
      return hit ? { rowIndex: hit.rowIndex, obj: readRows(tab, [hit.rowIndex])[0] } : null;
    }

    // Sets one column of the given rows in a single write, so that all change or none does. The
    // rows in between are written back as they were, formulas as formulas.
    // Changes: [{rowIndex, value}].
    function updateColumn(tab, header, changes) {
      const col = columns(tab).findIndex((c) => c.header === header);
      if (col < 0) throw new Error(`Unknown column ${tab}.${header}`);
      const last = lastDataRow(tab);
      const wanted = changes.map(({ rowIndex }) => rowIndex);
      wanted.forEach((i) => checkRow(tab, i, last));
      if (wanted.length === 0) return;
      const first = Math.min(...wanted);
      const span = Math.max(...wanted) - first + 1;
      const cells = store.read(tab, first, col + 1, span, 1);
      const formulas = store.formulas(tab, first, col + 1, span, 1);
      for (const { rowIndex, value } of changes) {
        cells[rowIndex - first] = [value];
        formulas[rowIndex - first] = [''];
      }
      store.write(tab, first, col + 1, cells, formulas);
    }

    // Enters a formula into one cell. Every other write stores its text as typed.
    function setFormula(tab, rowIndex, header, formula) {
      const col = columns(tab).findIndex((c) => c.header === header);
      if (col < 0) throw new Error(`Unknown column ${tab}.${header}`);
      checkRow(tab, rowIndex, lastDataRow(tab));
      store.write(tab, rowIndex, col + 1, [['']], [[formula]]);
    }

    return { readColumns, readRows, append, updateRow, updateRows, updateColumn, findRowById, setFormula };
  }

  return { HEADERS, textColumns, toBool, rowToObject, objectToRow, findUserByEmail, seedData, makeRepo };
})();

if (typeof module !== 'undefined') module.exports = { Sheets };
