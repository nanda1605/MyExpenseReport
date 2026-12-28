// The Apps Script side of the repository: the store that Sheets.makeRepo reads and writes
// through. Rows and columns are 1-based Sheet positions. Keep it thin: logic lives in sheets.js.
const SheetsRepo = {
  // setValues reads a string starting with "=" as a formula, and swallows a leading apostrophe as
  // its "this is text" mark. One more apostrophe in front stores either string as typed.
  literal(value) {
    return typeof value === 'string' && /^['=]/.test(value) ? `'${value}` : value;
  },

  store(spreadsheet) {
    const cache = {};
    const sheet = (tab) => {
      if (!cache[tab]) {
        cache[tab] = spreadsheet.getSheetByName(tab);
        if (!cache[tab]) throw new Error(`The Sheet has no ${tab} tab. Run seedSheet() first.`);
      }
      return cache[tab];
    };

    return {
      lastRow: (tab) => sheet(tab).getLastRow(),

      read: (tab, row, col, numRows, numCols) => sheet(tab).getRange(row, col, numRows, numCols).getValues(),

      // '' for a cell without one.
      formulas: (tab, row, col, numRows, numCols) => sheet(tab).getRange(row, col, numRows, numCols).getFormulas(),

      // Where `formulas` has one, it is entered in place of the value.
      write: (tab, row, col, values, formulas) => {
        const s = sheet(tab);
        // getRange fails past the last row, so add rows first. Copy the last row's formats onto them:
        // without the plain-text format, Sheets would convert dates, hashes and "=..." notes.
        const maxRows = s.getMaxRows();
        const missing = row + values.length - 1 - maxRows;
        if (missing > 0) {
          s.insertRowsAfter(maxRows, missing);
          const width = s.getMaxColumns();
          s.getRange(maxRows, 1, 1, width).copyFormatToRange(s, 1, width, maxRows + 1, maxRows + missing);
        }
        const entered = values.map((r, i) => r.map((v, j) => (formulas && formulas[i][j]) || SheetsRepo.literal(v)));
        s.getRange(row, col, values.length, values[0].length).setValues(entered);
      },
    };
  },
};
