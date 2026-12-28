// Rule actions (auto-categorising imports). Pure: repo, lock, error and id builders are injected.
const Rules = (() => {
  const LOCK_WAIT_MS = 30000;
  const TAB = 'Rules';
  const FIELDS = ['id', 'pattern', 'category', 'order', 'isRegex'];

  const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

  function makeRuleHandlers({ repo, lock, errors, newId, RE2JS }) {
    // The engine the importer runs (web/src/domain/rules.ts). JavaScript's RegExp accepts more.
    function compiles(pattern) {
      try {
        RE2JS.compile(pattern);
        return true;
      } catch (_) {
        return false;
      }
    }

    function check(condition, message) {
      if (!condition) throw errors.validation(message);
    }

    // Every rule with its Sheet row, deleted ones included.
    function readAll() {
      return repo.readColumns(TAB, [...FIELDS, 'deleted'], (r) => r.id !== '');
    }

    function toRule(row) {
      const out = {};
      for (const field of FIELDS) out[field] = row[field];
      if (out.order === null) out.order = 0;
      return out;
    }

    const categoryExists = (id) => repo.readColumns('Categories', ['id'], (c) => c.id === id).length > 0;

    const rules = {
      pattern: [(v) => typeof v === 'string' && v.trim() !== '' && v.length <= 200, 'pattern must be 1 to 200 characters'],
      category: [(v) => typeof v === 'string' && v !== '' && categoryExists(v), 'unknown category'],
      order: [(v) => Number.isSafeInteger(v) && v >= 0, 'order must be 0 or more'],
      isRegex: [(v) => typeof v === 'boolean', 'isRegex must be true or false'],
    };

    function withLock(write) {
      lock.waitLock(LOCK_WAIT_MS);
      try {
        return write();
      } finally {
        lock.releaseLock();
      }
    }

    return {
      listRules() {
        return readAll()
          .filter((r) => !r.deleted)
          .map(toRule)
          .sort((a, b) => a.order - b.order);
      },

      // Numbers the rules in the order given, all in one write, so a move is never half saved.
      // Sending it again does no harm. Every rule has to be listed: one left out would keep a number
      // that another now has, and which of the two wins would be up to chance.
      reorderRules(payload) {
        const ids = isObject(payload) ? payload.ids : undefined;
        check(
          Array.isArray(ids) && ids.length > 0 && ids.every((id) => typeof id === 'string' && id !== ''),
          'ids are required',
        );
        check(new Set(ids).size === ids.length, 'an id is listed twice');

        return withLock(() => {
          const all = readAll().filter((r) => !r.deleted);
          const rows = ids.map((id) => all.find((r) => r.id === id));
          check(rows.every(Boolean) && rows.length === all.length, 'the rules have changed, so try the move again');
          repo.updateColumn(TAB, 'order', rows.map((r, order) => ({ rowIndex: r.rowIndex, value: order })));
          return rows.map((r, order) => ({ ...toRule(r), order }));
        });
      },

      // Creates a rule, or changes the fields sent for an existing id. A client that sends its own
      // new id can retry a create without adding a second rule.
      saveRule(payload) {
        check(isObject(payload), 'A rule is required');
        const sent = {};
        for (const field of Object.keys(rules)) {
          if (payload[field] === undefined) continue;
          const [isValid, message] = rules[field];
          check(isValid(payload[field]), message);
          sent[field] = payload[field];
        }
        const { id = newId() } = payload;
        check(typeof id === 'string' && id !== '', 'id is malformed');

        return withLock(() => {
          const all = readAll();
          const existing = all.find((r) => r.id === id);
          if (existing && existing.deleted) throw errors.notFound('This rule was deleted');
          if (!existing) {
            check(/^[A-Za-z0-9-]{8,64}$/.test(id), 'id is malformed');
            check(sent.pattern !== undefined && sent.category !== undefined, 'a new rule needs a pattern and a category');
          }

          const row = existing
            ? { ...toRule(existing), ...sent }
            : {
                id,
                pattern: sent.pattern,
                category: sent.category,
                order: all.filter((r) => !r.deleted).reduce((next, r) => Math.max(next, r.order + 1), 0),
                isRegex: false,
                ...sent,
              };
          // Only when the pattern changes, so an older rule that fails the check can still be reordered.
          const changed = !existing || row.pattern !== existing.pattern || row.isRegex !== existing.isRegex;
          check(
            !changed || !row.isRegex || compiles(row.pattern),
            'pattern is not a supported regular expression (lookarounds and backreferences are not)',
          );

          if (existing) repo.updateRow(TAB, existing.rowIndex, { ...row, deleted: false });
          else repo.append(TAB, [{ ...row, deleted: false }]);
          return row;
        });
      },

      // Soft delete: the row stays, marked.
      deleteRule(payload) {
        const { id } = isObject(payload) ? payload : {};
        check(typeof id === 'string' && id !== '', 'id is required');

        return withLock(() => {
          const existing = readAll().find((r) => r.id === id);
          if (!existing) throw errors.notFound('No such rule');
          const row = toRule(existing);
          if (!existing.deleted) repo.updateRow(TAB, existing.rowIndex, { ...row, deleted: true });
          return row;
        });
      },
    };
  }

  return { makeRuleHandlers };
})();

if (typeof module !== 'undefined') module.exports = { Rules };
