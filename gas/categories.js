// Category actions. Pure: repo, lock and error builders are injected.
//
// Categories are never deleted, only archived: transactions, rules and budgets refer to them by id.
const Categories = (() => {
  const LOCK_WAIT_MS = 30000;
  const TAB = 'Categories';
  const FIELDS = ['id', 'name', 'type', 'icon', 'color', 'order', 'archived'];
  const TYPES = ['expense', 'income'];
  const DEFAULT_COLOR = '#0f766e';

  const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
  // Names that differ only in case, spacing or Unicode form look the same on screen.
  const comparable = (name) => name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

  function makeCategoryHandlers({ repo, lock, errors }) {
    function check(condition, message) {
      if (!condition) throw errors.validation(message);
    }

    // Every category with its Sheet row, skipping rows cleared by hand.
    function readAll() {
      return repo.readColumns(TAB, FIELDS, (c) => c.id !== '');
    }

    // Blank cells (a row typed in by hand) get the defaults of a new category, so that what is
    // listed can be saved again.
    function toCategory(row) {
      const out = {};
      for (const field of FIELDS) out[field] = row[field];
      if (out.color === '') out.color = DEFAULT_COLOR;
      if (out.order === null) out.order = 0;
      return out;
    }

    const rules = {
      name: [(v) => typeof v === 'string' && v.trim() !== '' && v.trim().length <= 50, 'name must be 1 to 50 characters'],
      type: [(v) => TYPES.includes(v), 'type must be expense or income'],
      icon: [(v) => typeof v === 'string' && v.length <= 16, 'icon must be at most 16 characters'],
      color: [(v) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v), 'color must look like #1d4ed8'],
      order: [(v) => Number.isSafeInteger(v) && v >= 0, 'order must be 0 or more'],
      archived: [(v) => typeof v === 'boolean', 'archived must be true or false'],
    };

    return {
      listCategories() {
        return readAll()
          .map(toCategory)
          .sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || a.order - b.order);
      },

      // Numbers the listed categories in the order given, all in one write: a move can never be
      // half saved. Sending it again does no harm. Categories not listed keep their number.
      reorderCategories(payload) {
        const ids = isObject(payload) ? payload.ids : undefined;
        check(
          Array.isArray(ids) && ids.length > 0 && ids.every((id) => typeof id === 'string' && id !== ''),
          'ids are required',
        );
        check(new Set(ids).size === ids.length, 'an id is listed twice');

        lock.waitLock(LOCK_WAIT_MS);
        try {
          const all = readAll();
          const rows = ids.map((id) => all.find((c) => c.id === id));
          check(rows.every(Boolean), 'there is no such category');
          check(rows.every((c) => c.type === rows[0].type), 'only categories of one type can be ordered together');
          repo.updateColumn(TAB, 'order', rows.map((c, order) => ({ rowIndex: c.rowIndex, value: order })));
          return rows.map((c, order) => ({ ...toCategory(c), order }));
        } finally {
          lock.releaseLock();
        }
      },

      // Creates the category, or changes the fields sent for an existing id. The client makes up
      // new ids, so a retried create cannot add a second row.
      saveCategory(payload) {
        check(isObject(payload), 'A category is required');
        const { id } = payload;
        check(typeof id === 'string' && id !== '', 'id is required');
        const sent = {};
        for (const field of Object.keys(rules)) {
          if (payload[field] === undefined) continue;
          const [isValid, message] = rules[field];
          check(isValid(payload[field]), message);
          sent[field] = field === 'name' ? payload.name.trim() : payload[field];
        }

        lock.waitLock(LOCK_WAIT_MS);
        try {
          const all = readAll();
          const existing = all.find((c) => c.id === id);
          if (existing) {
            check(sent.type === undefined || sent.type === existing.type, 'the type of a category cannot change');
          } else {
            // Seed ids are short words; only new ids have to look like the client's generated ones.
            check(/^[A-Za-z0-9-]{8,64}$/.test(id), 'id is malformed');
            check(sent.name !== undefined && sent.type !== undefined, 'a new category needs a name and a type');
          }

          const type = existing ? existing.type : sent.type;
          const sameType = all.filter((c) => c.type === type && c.id !== id);
          const row = existing
            ? { ...toCategory(existing), ...sent }
            : {
                id,
                name: sent.name,
                type,
                icon: '',
                color: DEFAULT_COLOR,
                order: sameType.reduce((next, c) => Math.max(next, c.order + 1), 0),
                archived: false,
                ...sent,
              };

          // Only a new or changed name is compared, so hand-made duplicates can still be edited.
          if (!existing || comparable(row.name) !== comparable(existing.name)) {
            const wanted = comparable(row.name);
            check(!sameType.some((c) => comparable(c.name) === wanted), 'there is already a category with this name');
          }

          if (existing) repo.updateRow(TAB, existing.rowIndex, row);
          else repo.append(TAB, [row]);
          return row;
        } finally {
          lock.releaseLock();
        }
      },
    };
  }

  return { makeCategoryHandlers };
})();

if (typeof module !== 'undefined') module.exports = { Categories };
