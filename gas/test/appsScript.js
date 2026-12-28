// Test helpers: run the pushed files as Apps Script does (one shared global scope, no `module`),
// against a small in-memory fake of SpreadsheetApp. Not pushed (see .claspignore).
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const GAS_DIR = path.join(__dirname, '..');

// The files clasp pushes (keep in step with .claspignore).
function pushedFiles() {
  return fs
    .readdirSync(GAS_DIR)
    .filter((f) => /\.(gs|js)$/.test(f) && !f.endsWith('.test.js'))
    .sort();
}

const TZ = 'Europe/Berlin';
const formatDate = (d, tz, pattern) => {
  if (pattern !== 'yyyy-MM-dd') throw new Error(`fake formatDate: unsupported pattern ${pattern}`);
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
};

// Utilities: date formatting (the Sheet) and hashing (sign-in, authGas.gs).
const utilities = {
  formatDate,
  getUuid: () => crypto.randomUUID(),
  DigestAlgorithm: { SHA_256: 'sha256' },
  computeDigest: (algorithm, text) => [...crypto.createHash(algorithm).update(text).digest()],
  base64Encode: (bytes) => Buffer.from(bytes).toString('base64'),
};

// Fakes for the services authGas.gs binds to. `google` (from googleSays) records what tokeninfo was asked.
function authServices({ clientId = 'client-123', google = googleSays(400) } = {}) {
  const store = new Map();
  return {
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (name) => (name === 'CLIENT_ID' ? clientId : null) }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (key) => (store.has(key) ? store.get(key) : null),
        put: (key, value) => store.set(key, value),
      }),
    },
    UrlFetchApp: {
      fetch: (url, options) => {
        google.calls.push({ url, options });
        return { getResponseCode: () => google.status, getContentText: () => JSON.stringify(google.claims) };
      },
    },
  };
}

// What the fake tokeninfo answers: an HTTP status and the claims of a token for `email`.
function googleSays(status, overrides = {}) {
  return {
    calls: [],
    status,
    claims: {
      iss: 'https://accounts.google.com',
      aud: 'client-123',
      exp: String(Math.floor(Date.now() / 1000) + 3600),
      email: 'stranger@example.com',
      email_verified: 'true',
      ...overrides,
    },
  };
}

// A JWT-shaped token that passes the local checks in auth.js, so the fake Google gets asked.
const TOKEN = ['{}', JSON.stringify({ aud: 'client-123', exp: Math.floor(Date.now() / 1000) + 3600 }), 'sig']
  .map((part) => Buffer.from(part).toString('base64url'))
  .join('.');

// Values Sheets would convert when the cell is not plain text.
function autoConvert(value) {
  if (typeof value !== 'string') return value;
  if (/^\d{4}-\d{2}(-\d{2})?$/.test(value)) return new Date(`${value.length === 7 ? `${value}-01` : value}T00:00:00Z`);
  if (/^-?\d+(\.\d+)?(e\d+)?$/i.test(value)) return Number(value);
  if (/^(TRUE|FALSE)$/i.test(value)) return value.toUpperCase() === 'TRUE';
  if (value.startsWith('=')) return `<formula result of ${value}>`;
  return value;
}

// What a cell holds after setValues. A leading apostrophe marks text and is not part of the value;
// "=" starts a formula, assumed here to do so even in a plain-text cell.
function enter(value, plainText) {
  if (typeof value === 'string' && value.startsWith("'")) return value.slice(1);
  if (typeof value === 'string' && value.startsWith('=')) return `<formula result of ${value}>`;
  if (plainText) return value === '' ? '' : String(value);
  return autoConvert(value);
}

class FakeRange {
  constructor(sheet, row, col, numRows, numCols) {
    Object.assign(this, { sheet, row, col, numRows, numCols });
  }

  getValues() {
    this.sheet.reads.push({ row: this.row, col: this.col, numRows: this.numRows, numCols: this.numCols });
    return Array.from({ length: this.numRows }, (_, r) =>
      Array.from({ length: this.numCols }, (_, c) => {
        const v = (this.sheet.cells[this.row - 1 + r] || [])[this.col - 1 + c];
        return v === undefined ? '' : v;
      }),
    );
  }

  // The formula of each cell, or '' for a plain value.
  getFormulas() {
    return Array.from({ length: this.numRows }, (_, r) =>
      Array.from({ length: this.numCols }, (_, c) => this.sheet.formulas.get(`${this.row + r}:${this.col + c}`) ?? ''),
    );
  }

  setValues(values) {
    if (values.length !== this.numRows || values.some((r) => r.length !== this.numCols)) {
      throw new Error('fake setValues: the data does not match the range size');
    }
    values.forEach((rowValues, r) => {
      const target = (this.sheet.cells[this.row - 1 + r] ||= []);
      rowValues.forEach((v, c) => {
        const col = this.col + c;
        target[col - 1] = enter(v, this.sheet.formatAt(this.row + r, col) === '@');
        const key = `${this.row + r}:${col}`;
        if (typeof v === 'string' && v.startsWith('=')) this.sheet.formulas.set(key, v);
        else this.sheet.formulas.delete(key);
      });
    });
    return this;
  }

  setNumberFormat(format) {
    for (let r = this.row; r < this.row + this.numRows; r++) {
      for (let c = this.col; c < this.col + this.numCols; c++) this.sheet.formats.set(`${r}:${c}`, format);
    }
    return this;
  }

  // Copies this range's formats to rows row..rowEnd, columns column..columnEnd of `sheet` (1-based, inclusive).
  copyFormatToRange(sheet, column, columnEnd, row, rowEnd) {
    if (this.numRows !== 1) throw new Error('fake copyFormatToRange: single source row only');
    for (let r = row; r <= rowEnd; r++) {
      for (let c = column; c <= columnEnd; c++) {
        const format = this.sheet.formatAt(this.row, c);
        if (format) sheet.formats.set(`${r}:${c}`, format);
        else sheet.formats.delete(`${r}:${c}`);
      }
    }
  }

  setFontWeight() {
    return this;
  }
}

class FakeSheet {
  constructor(name) {
    Object.assign(this, { name, cells: [], formats: new Map(), formulas: new Map(), frozenRows: 0, maxRows: 1000, maxCols: 26, reads: [] });
  }

  getName() {
    return this.name;
  }

  setName(name) {
    this.name = name;
    return this;
  }

  getLastRow() {
    for (let r = this.cells.length; r > 0; r--) {
      if ((this.cells[r - 1] || []).some((v) => v !== '' && v !== undefined)) return r;
    }
    return 0;
  }

  getLastColumn() {
    return this.getLastRow() === 0 ? 0 : Math.max(...this.cells.map((r) => (r || []).length));
  }

  formatAt(row, col) {
    return this.formats.get(`${row}:${col}`);
  }

  // Columns whose every row has `format` (test convenience).
  columnsFormatted(format) {
    const cols = [];
    for (let c = 1; c <= this.maxCols; c++) {
      let all = true;
      for (let r = 1; r <= this.maxRows && all; r++) all = this.formatAt(r, c) === format;
      if (all) cols.push(c);
    }
    return cols;
  }

  getMaxColumns() {
    return this.maxCols;
  }

  getMaxRows() {
    return this.maxRows;
  }

  insertRowsAfter(after, howMany) {
    if (after !== this.maxRows) throw new Error('fake: insert at the end only');
    this.maxRows += howMany;
  }

  deleteRow(row) {
    if (row < 1 || row > this.maxRows) throw new Error(`fake deleteRow: out of bounds (${row})`);
    this.cells.splice(row - 1, 1);
    const shifted = new Map();
    for (const [key, format] of this.formats) {
      const [r, c] = key.split(':').map(Number);
      if (r !== row) shifted.set(`${r > row ? r - 1 : r}:${c}`, format);
    }
    this.formats = shifted;
    this.maxRows -= 1;
  }

  setFrozenRows(n) {
    this.frozenRows = n;
  }

  getRange(row, col, numRows = 1, numCols = 1) {
    if (row < 1 || col < 1 || numRows < 1 || numCols < 1 || row + numRows - 1 > this.maxRows || col + numCols - 1 > this.maxCols) {
      throw new Error(`fake getRange: out of bounds (${row}, ${col}, ${numRows}, ${numCols})`);
    }
    return new FakeRange(this, row, col, numRows, numCols);
  }

  // Test convenience: the cell values as Sheets would return them, header included.
  rows() {
    const last = this.getLastRow();
    return last === 0 ? [] : this.getRange(1, 1, last, this.getLastColumn() || 1).getValues();
  }
}

class FakeSpreadsheet {
  constructor(name = 'Expense Tracker', sheetNames = ['Sheet1']) {
    this.name = name;
    this.sheets = sheetNames.map((n) => new FakeSheet(n));
  }

  getName() {
    return this.name;
  }

  getSheetByName(name) {
    return this.sheets.find((s) => s.name === name) || null;
  }

  getSheets() {
    return [...this.sheets];
  }

  insertSheet(name) {
    if (this.getSheetByName(name)) throw new Error(`fake: sheet ${name} exists`);
    const sheet = new FakeSheet(name);
    this.sheets.push(sheet);
    return sheet;
  }

  deleteSheet(sheet) {
    if (this.sheets.length === 1) throw new Error('fake: cannot delete the last sheet');
    this.sheets = this.sheets.filter((s) => s !== sheet);
  }

  getSpreadsheetTimeZone() {
    return TZ;
  }

  getUrl() {
    return `https://docs.google.com/spreadsheets/d/fake-${this.name}`;
  }
}

// Loads the pushed files into one shared scope with fake Apps Script services.
function loadAppsScript({ order = pushedFiles(), spreadsheet = new FakeSpreadsheet(), globals = {} } = {}) {
  const created = [];
  const locks = [];
  const context = vm.createContext({
    LockService: {
      getScriptLock: () => ({
        waitLock: () => locks.push('lock'),
        releaseLock: () => locks.push('release'),
      }),
    },
    console: { log() {}, error() {}, warn() {} },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (text) => ({ text, setMimeType: (mime) => ({ text, mime }) }),
    },
    SpreadsheetApp: {
      getActive: () => spreadsheet,
      flush: () => locks.push('flush'),
      create: (name) => {
        const ss = new FakeSpreadsheet(name);
        created.push(ss);
        return ss;
      },
    },
    Utilities: utilities,
    ...authServices(),
    ...globals,
  });
  for (const file of order) {
    vm.runInContext(fs.readFileSync(path.join(GAS_DIR, file), 'utf8'), context, { filename: file });
  }
  const run = (code) => vm.runInContext(code, context);
  // Results cross from the vm realm as JSON, so test assertions compare plain values.
  const call = (fn, ...args) => {
    context.__args = args;
    return JSON.parse(JSON.stringify(run(`${fn}(...__args)`) ?? null));
  };
  const post = (body) => {
    context.__event = body === undefined ? {} : { postData: { contents: body } };
    const out = run('doPost(__event)');
    if (out.mime !== 'application/json') throw new Error(`doPost answered with ${out.mime}`);
    return JSON.parse(out.text);
  };
  return { context, run, call, post, spreadsheet, created, locks };
}

module.exports = { pushedFiles, loadAppsScript, FakeSpreadsheet, TZ, authServices, googleSays, TOKEN };
