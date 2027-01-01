// The real repository over arrays, one per tab (row 1 is the header), and a lock that records
// its use and fails when taken twice.
const { Sheets } = require('../sheets.js');

function memoryRepo() {
  const tabs = {};
  const rows = (tab) => (tabs[tab] ||= [Sheets.HEADERS[tab]]);
  const store = {
    lastRow: (tab) => rows(tab).length,
    read: (tab, row, col, numRows, numCols) =>
      rows(tab)
        .slice(row - 1, row - 1 + numRows)
        .map((r) => r.slice(col - 1, col - 1 + numCols)),
    // The arrays hold plain values only.
    formulas: (tab, row, col, numRows, numCols) => Array.from({ length: numRows }, () => Array(numCols).fill('')),
    // A formula is kept as its text, in place of the value.
    write: (tab, row, col, values, formulas) =>
      values.forEach((v, i) => {
        const next = [...(rows(tab)[row - 1 + i] ?? [])];
        next.splice(col - 1, v.length, ...v.map((value, j) => formulas?.[i][j] || value));
        rows(tab)[row - 1 + i] = next;
      }),
  };
  const repo = Sheets.makeRepo(store, (d) => d.toISOString().slice(0, 10));
  return { repo, store, stored: (tab) => rows(tab).slice(1).map((r) => Sheets.rowToObject(tab, r)) };
}

// Writes made without the lock throw, so every write path is checked.
function lockedRepo() {
  const { repo, stored, store } = memoryRepo();
  const log = [];
  const state = { held: false, onWait: null };
  const lock = {
    waitLock: (ms) => {
      const hook = state.onWait;
      state.onWait = null;
      if (hook) hook(); // another request runs to completion while this one waits
      if (state.held) throw new Error('lock taken twice');
      state.held = true;
      log.push(`lock ${ms}`);
    },
    releaseLock: () => {
      state.held = false;
      log.push('release');
    },
  };
  const guarded = (method) => (...args) => {
    if (!state.held) throw new Error(`${method} without the lock`);
    return repo[method](...args);
  };
  return { repo: { ...repo, append: guarded('append'), updateRow: guarded('updateRow'), updateRows: guarded('updateRows'), updateColumn: guarded('updateColumn'), setFormula: guarded('setFormula') }, seed: repo.append, stored, store, lock, log, state };
}

const thrownCode = (fn) => {
  try {
    fn();
  } catch (err) {
    return err.code;
  }
  throw new Error('expected the handler to throw');
};

module.exports = { lockedRepo, thrownCode };
