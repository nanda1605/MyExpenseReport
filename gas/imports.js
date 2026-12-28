// Import actions: bulk add, undo and history. Pure: repo, lock, hash, id and error builders are
// injected.
const Imports = (() => {
  const LOCK_WAIT_MS = 30000;
  const TAB = 'Imports';
  const FIELDS = [
    'batchId', 'filename', 'importedAt', 'importedBy', 'rowCount', 'skippedDuplicates', 'status', 'undoneAt',
    'requestHash',
  ];
  // Written before the transactions and made 'active' after them, so a run that stops in between
  // leaves the details of the import behind.
  const PENDING = 'pending';
  const TYPES = ['expense', 'income'];
  const MAX_TEXT = 1000; // as for a single transaction

  const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
  const isId = (value) => typeof value === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(value);
  const isText = (value) => typeof value === 'string' && value.length <= MAX_TEXT;

  function isDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    // Rejects 2026-02-30, which Date would roll over into March.
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  function makeImportHandlers({ repo, lock, txHash, exactHash, errors, newId, now = () => new Date().toISOString() }) {
    function check(condition, message) {
      if (!condition) throw errors.validation(message);
    }

    function withLock(write) {
      lock.waitLock(LOCK_WAIT_MS);
      try {
        return write();
      } finally {
        lock.releaseLock();
      }
    }

    const findBatch = (batchId) => repo.readColumns(TAB, FIELDS, (b) => b.batchId === batchId)[0];

    const resultOf = (batch) => ({
      batchId: batch.batchId,
      added: batch.rowCount || 0,
      skipped: batch.skippedDuplicates || 0,
    });

    // Tells a retry from another request under the same batchId. The "h" keeps Sheets from reading
    // the hash as a number.
    function fingerprint(rows) {
      const sent = rows.map((r) => {
        const fields = [r.date, r.type, r.amountCents, r.category || '', r.note, r.force === true];
        return r.skip === true ? [...fields, 'skip'] : fields;
      });
      return `h${exactHash(JSON.stringify(sent))}`;
    }

    // The category is checked later, only for the rows that get written.
    function checkRow(row, index) {
      const where = `row ${index + 1}: `;
      check(isObject(row), `${where}not a transaction`);
      check(isDate(row.date), `${where}date must be YYYY-MM-DD`);
      check(TYPES.includes(row.type), `${where}type must be expense or income`);
      check(Number.isSafeInteger(row.amountCents) && row.amountCents > 0, `${where}amount must be greater than 0`);
      check(isText(row.note), `${where}note must be text of at most ${MAX_TEXT} characters`);
      for (const flag of ['force', 'skip']) {
        check(row[flag] === undefined || typeof row[flag] === 'boolean', `${where}${flag} must be true or false`);
      }
    }

    const handlers = {
      // Writes a whole statement at once. The client sends the same batchId on every retry.
      bulkAddTransactions(payload, ctx) {
        const { batchId, filename, rows } = isObject(payload) ? payload : {};
        check(isId(batchId), 'batchId is missing or malformed');
        check(isText(filename) && filename !== '', 'filename is required');
        check(Array.isArray(rows) && rows.length > 0, 'rows are required');
        rows.forEach(checkRow);

        const requestHash = fingerprint(rows);
        const findSame = () => {
          const batch = findBatch(batchId);
          if (batch) {
            check(
              batch.requestHash === requestHash && batch.filename === filename && batch.importedBy === ctx.user.email,
              'this batchId was already used for a different import',
            );
          }
          return batch;
        };

        const done = findSame();
        if (done && done.status !== PENDING) return resultOf(done);

        return withLock(() => {
          const batch = findSame();
          if (batch && batch.status !== PENDING) return resultOf(batch);

          // Read under the lock, so that two people importing one statement cannot both add it.
          const stored = repo.readColumns('Transactions', ['hash', 'importBatchId', 'deleted']);
          const written = stored.some((t) => t.importBatchId === batchId);
          if (batch && written) {
            const { rowIndex, ...fields } = batch;
            repo.updateRow(TAB, rowIndex, { ...fields, status: 'active' });
            return resultOf(batch);
          }
          check(!written, 'this batchId is already on transactions, but not in the import history');

          const existing = new Set(stored.filter((t) => !t.deleted).map((t) => t.hash));
          const types = new Map(repo.readColumns('Categories', ['id', 'type']).map((c) => [c.id, c.type]));
          const at = now();
          const added = [];
          rows.forEach(({ date, type, amountCents, category, note, force, skip }, index) => {
            if (skip === true) return;
            const hash = txHash(date, amountCents, note);
            if (existing.has(hash) && force !== true) return;
            check(
              typeof category === 'string' && category !== '' && types.get(category) === type,
              `row ${index + 1}: a category of the right type is required`,
            );
            added.push({
              id: newId(),
              date,
              type,
              amountCents,
              category,
              note,
              account: '',
              source: 'import',
              createdBy: ctx.user.email,
              createdByName: ctx.user.displayName,
              updatedBy: ctx.user.email,
              importBatchId: batchId,
              hash,
              createdAt: at,
              updatedAt: at,
              deleted: false,
            });
          });

          // An earlier try may have left a record but no rows: its file name, caller and time stay.
          const record = {
            batchId,
            filename,
            importedAt: batch ? batch.importedAt : at,
            importedBy: ctx.user.email,
            rowCount: added.length,
            skippedDuplicates: rows.length - added.length,
            status: PENDING,
            undoneAt: '',
            requestHash,
          };
          if (batch) repo.updateRow(TAB, batch.rowIndex, record);
          else repo.append(TAB, [record]);
          repo.append('Transactions', added);
          const rowIndex = batch ? batch.rowIndex : findBatch(batchId).rowIndex;
          repo.updateRow(TAB, rowIndex, { ...record, status: 'active' });
          return resultOf(record);
        });
      },

      // Soft-deletes what the batch added. Any member may; a second call removes nothing.
      undoImport(payload, ctx) {
        const { batchId } = isObject(payload) ? payload : {};
        check(isId(batchId), 'batchId is missing or malformed');

        return withLock(() => {
          const batch = findBatch(batchId);
          if (!batch) throw errors.notFound('No such import');

          const at = now();
          const found = repo.readColumns(
            'Transactions',
            ['importBatchId', 'deleted'],
            (t) => t.importBatchId === batchId && !t.deleted,
          );
          const indices = found.map((t) => t.rowIndex);
          const changes = repo.readRows('Transactions', indices).map((obj, i) => ({
            rowIndex: indices[i],
            obj: { ...obj, deleted: true, updatedBy: ctx.user.email, updatedAt: at },
          }));
          repo.updateRows('Transactions', changes);

          if (batch.status !== 'undone') {
            const { rowIndex, ...fields } = batch;
            repo.updateRow(TAB, rowIndex, { ...fields, status: 'undone', undoneAt: at });
          }
          return { removed: changes.length };
        });
      },

      // Newest first. undoneAt is left out while a batch has not been undone. An interrupted
      // import is listed once it has rows, so that it can be undone.
      listImports() {
        const batches = repo.readColumns(TAB, FIELDS, (b) => b.batchId !== '');
        const written = batches.some((b) => b.status === PENDING)
          ? new Set(repo.readColumns('Transactions', ['importBatchId']).map((t) => t.importBatchId))
          : null;
        return batches
          .filter((b) => b.status !== PENDING || written.has(b.batchId))
          .map(({ rowIndex, undoneAt, requestHash, status, ...batch }) => ({
            ...batch,
            rowCount: batch.rowCount || 0,
            skippedDuplicates: batch.skippedDuplicates || 0,
            status: status === 'undone' ? 'undone' : 'active',
            ...(undoneAt ? { undoneAt } : {}),
          }))
          .sort((a, b) => b.importedAt.localeCompare(a.importedAt));
      },
    };

    // The name the app uses since rows can be marked skip. A server from before that does not know
    // it and writes nothing, where it would have ignored the mark.
    return { ...handlers, importStatement: handlers.bulkAddTransactions };
  }

  return { makeImportHandlers };
})();

if (typeof module !== 'undefined') module.exports = { Imports };
