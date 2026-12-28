// User management, for owners only. Pure: repo, lock, mapping (Sheets) and error builders are
// injected. Reading the list is the listUsers built-in (handlers.js).
//
// The Users tab has no id column: a person is their email, whatever its case.
const Users = (() => {
  const LOCK_WAIT_MS = 30000;
  const TAB = 'Users';
  const ROLES = ['owner', 'member'];
  const DEFAULT_COLOR = '#0f766e';

  const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
  const normalise = (email) => String(email).trim().toLowerCase();

  function makeUserHandlers({ repo, lock, mapping, errors }) {
    function check(condition, message) {
      if (!condition) throw errors.validation(message);
    }

    const rules = {
      displayName: [(v) => typeof v === 'string' && v.trim() !== '' && v.trim().length <= 50, 'name must be 1 to 50 characters'],
      role: [(v) => ROLES.includes(v), 'role must be owner or member'],
      color: [(v) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v), 'color must look like #1d4ed8'],
      active: [(v) => typeof v === 'boolean', 'active must be true or false'],
    };

    const isActiveOwner = (user) => Boolean(user) && user.active && user.role === 'owner';

    // `adding` refuses an email that is already listed, checked under the lock.
    function save(payload, ctx, adding) {
      if (ctx.user.role !== 'owner') throw errors.forbidden('Only the owner can manage users');
      check(isObject(payload), 'A user is required');
      const email = typeof payload.email === 'string' ? normalise(payload.email) : '';
      check(email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'a valid email is required');

      const sent = {};
      for (const field of Object.keys(rules)) {
        // A blank role or color is what a row typed in by hand lists: it means "not set".
        const blank = (field === 'role' || field === 'color') && payload[field] === '';
        if (payload[field] === undefined || blank) continue;
        const [isValid, message] = rules[field];
        check(isValid(payload[field]), message);
        sent[field] = field === 'displayName' ? payload.displayName.trim() : payload[field];
      }

      lock.waitLock(LOCK_WAIT_MS);
      try {
        const all = repo.readColumns(TAB, mapping.HEADERS.Users, (u) => u.email.trim() !== '');
        // Checked again: ctx.user was read before the lock, and may have been demoted since.
        if (!isActiveOwner(mapping.findUserByEmail(all, ctx.user.email))) {
          throw errors.forbidden('Only the owner can manage users');
        }
        const rows = all.filter((u) => normalise(u.email) === email);
        // The row sign-in goes by.
        const current = mapping.findUserByEmail(all, email);
        check(!adding || !current, 'this email is already in the list');
        if (!current) check(sent.displayName !== undefined, 'a new user needs a name');

        const next = {
          displayName: current ? current.displayName : '',
          role: (current && current.role) || 'member',
          color: (current && current.color) || DEFAULT_COLOR,
          active: current ? current.active : true,
          ...sent,
        };

        if (isActiveOwner(current) && !isActiveOwner(next)) {
          const another = all.some(
            (u) => normalise(u.email) !== email && isActiveOwner(mapping.findUserByEmail(all, u.email)),
          );
          check(another, 'there must be at least one active owner');
        }

        // The stored spelling of an email is kept: entries are attributed to it.
        if (!current) repo.append(TAB, [{ email, ...next }]);
        // Every row with this email, or a second active row would still let the person in.
        else for (const row of rows) repo.updateRow(TAB, row.rowIndex, { email: row.email, ...next });
        return { email: current ? current.email : email, ...next };
      } finally {
        lock.releaseLock();
      }
    }

    return {
      // Adds a person, or changes the fields sent for one already listed.
      saveUser: (payload, ctx) => save(payload, ctx, false),

      // Adds a person who is not listed yet, so that no one is changed by mistake.
      addUser: (payload, ctx) => save(payload, ctx, true),

      // Every user, for the owner's screen. Null for anyone else, rather than FORBIDDEN: they may
      // still use the app, which listUsers cannot tell apart from a list of inactive people.
      listAllUsers(_payload, ctx) {
        if (ctx.user.role !== 'owner') return null;
        return repo
          .readColumns(TAB, mapping.HEADERS.Users, (u) => u.email.trim() !== '')
          .map(({ rowIndex, ...user }) => user);
      },
    };
  }

  return { makeUserHandlers };
})();

if (typeof module !== 'undefined') module.exports = { Users };
