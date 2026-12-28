// Transaction actions. Pure: repo, lock, hash and error builders are injected.
//
// Reads run outside the lock. Every write takes it, and add re-checks the id inside it, so a
// retried or duplicated request cannot write twice.
const Transactions = (() => {
  const LOCK_WAIT_MS = 30000;
  const TAB = 'Transactions';
  const TYPES = ['expense', 'income'];
  const PATCHABLE = ['date', 'type', 'amountCents', 'category', 'note', 'account'];
  const HASHED = ['date', 'amountCents', 'note'];
  // Well under a cell's 50,000 characters: a write that can never succeed would be retried forever.
  const MAX_TEXT = 1000;

  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

  const isDay = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

  function isDate(value) {
    if (!isDay(value)) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    // Rejects 2026-02-30, which Date would roll over into March.
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  function makeTransactionHandlers({ repo, lock, txHash, errors, now = () => new Date().toISOString() }) {
    function check(condition, message) {
      if (!condition) throw errors.validation(message);
    }

    function checkId(id) {
      check(typeof id === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(id), 'id is missing or malformed');
    }

    // 'expense' or 'income', or null for an unknown id. Archived categories are accepted: an entry
    // queued offline may arrive after archiving.
    function categoryType(id) {
      if (typeof id !== 'string' || id === '') return null;
      const found = repo.readColumns('Categories', ['id', 'type'], (c) => c.id === id)[0];
      return found ? found.type : null;
    }

    // An expense filed under Salary would distort every report by category.
    function checkCategoryType({ category, type }) {
      check(categoryType(category) === type, 'category does not belong to this type');
    }

    const text = (value) => typeof value === 'string' && value.length <= MAX_TEXT;
    const rules = {
      date: [isDate, 'date must be YYYY-MM-DD'],
      type: [(v) => TYPES.includes(v), 'type must be expense or income'],
      amountCents: [(v) => Number.isSafeInteger(v) && v > 0, 'amount must be greater than 0'],
      category: [(v) => categoryType(v) !== null, 'unknown category'],
      note: [text, `note must be text of at most ${MAX_TEXT} characters`],
      account: [text, `account must be text of at most ${MAX_TEXT} characters`],
    };

    function checkFields(values, keys) {
      for (const key of keys) {
        const [isValid, message] = rules[key];
        check(isValid(values[key]), message);
      }
    }

    function withLock(write) {
      lock.waitLock(LOCK_WAIT_MS);
      try {
        return write();
      } finally {
        lock.releaseLock();
      }
    }

    function findOrFail(id) {
      const found = repo.findRowById(TAB, id);
      if (!found) throw errors.notFound('No such transaction');
      return found;
    }

    return {
      listTransactions(payload) {
        const { from, to } = isObject(payload) ? payload : {};
        check(isDate(from) && isDate(to) && from <= to, 'from and to must be dates, with from on or before to');
        // Dates are compared as text, so a hand-typed "2026-1-5" is left out, as in the balance.
        const wanted = (t) => !t.deleted && isDay(t.date) && t.date >= from && t.date <= to;
        const rows = repo.readColumns(TAB, ['date', 'deleted'], wanted);
        const found = repo.readRows(
          TAB,
          rows.map((r) => r.rowIndex),
        );
        // Checked again: without the lock, a row may have been deleted or re-dated in between.
        return found.filter(wanted);
      },

      addTransaction(payload, ctx) {
        check(isObject(payload), 'A transaction is required');
        checkId(payload.id);
        // Looked up before the other checks: a retry of a saved entry must succeed.
        const existing = repo.findRowById(TAB, payload.id);
        if (existing) return existing.obj;

        const fields = {};
        for (const key of PATCHABLE) fields[key] = payload[key];
        if (fields.note === undefined) fields.note = '';
        if (fields.account === undefined) fields.account = '';
        checkFields(fields, PATCHABLE);
        checkCategoryType(fields);

        return withLock(() => {
          // Checked again: the same request may have been written while this one waited.
          const raced = repo.findRowById(TAB, payload.id);
          if (raced) return raced.obj;

          const at = now();
          // Everything not listed in PATCHABLE is set here, whatever the client sent.
          const row = {
            id: payload.id,
            ...fields,
            source: 'manual',
            createdBy: ctx.user.email,
            createdByName: ctx.user.displayName,
            updatedBy: ctx.user.email,
            importBatchId: '',
            hash: txHash(fields.date, fields.amountCents, fields.note),
            createdAt: at,
            updatedAt: at,
            deleted: false,
          };
          repo.append(TAB, [row]);
          return row;
        });
      },

      updateTransaction(payload, ctx) {
        const { id, patch } = isObject(payload) ? payload : {};
        checkId(id);
        check(isObject(patch) && Object.keys(patch).length > 0, 'patch is required');
        const keys = Object.keys(patch);
        check(
          keys.every((key) => PATCHABLE.includes(key) && has(patch, key)),
          `Only ${PATCHABLE.join(', ')} can be changed`,
        );
        checkFields(patch, keys);

        return withLock(() => {
          const { rowIndex, obj } = findOrFail(id);
          if (obj.deleted) throw errors.notFound('This transaction was deleted');

          const row = { ...obj, ...patch, updatedBy: ctx.user.email, updatedAt: now() };
          // Checked on the merged row, since a patch may change only one of the two.
          if (keys.includes('type') || keys.includes('category')) checkCategoryType(row);
          if (keys.some((key) => HASHED.includes(key))) row.hash = txHash(row.date, row.amountCents, row.note);
          repo.updateRow(TAB, rowIndex, row);
          return row;
        });
      },

      deleteTransaction(payload, ctx) {
        const { id } = isObject(payload) ? payload : {};
        checkId(id);

        return withLock(() => {
          const { rowIndex, obj } = findOrFail(id);
          if (obj.deleted) return obj; // a retry

          const row = { ...obj, deleted: true, updatedBy: ctx.user.email, updatedAt: now() };
          repo.updateRow(TAB, rowIndex, row);
          return row;
        });
      },
    };
  }

  return { makeTransactionHandlers };
})();

if (typeof module !== 'undefined') module.exports = { Transactions };
