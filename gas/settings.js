// Settings actions. Pure: repo, lock, mapping (Sheets) and error builders are injected.
//
// The Settings tab holds one row, shared by both members.
const Settings = (() => {
  const LOCK_WAIT_MS = 30000;
  const TAB = 'Settings';
  const OWNER_ONLY = ['currency', 'locale', 'weekStart', 'openingBalanceCents'];
  // Under a cell's 50,000 characters.
  const MAX_PROFILES = 40000;

  const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

  function isProfiles(value) {
    if (typeof value !== 'string' || value.length > MAX_PROFILES) return false;
    if (value === '') return true;
    try {
      JSON.parse(value);
      return true;
    } catch (_) {
      return false;
    }
  }

  function makeSettingsHandlers({ repo, lock, mapping, errors }) {
    function check(condition, message) {
      if (!condition) throw errors.validation(message);
    }

    const rules = {
      currency: [(v) => v === 'EUR', 'currency must be EUR'],
      locale: [(v) => v === 'de-DE', 'locale must be de-DE'],
      weekStart: [(v) => v === 1, 'weeks start on Monday'],
      openingBalanceCents: [(v) => Number.isSafeInteger(v), 'opening balance must be whole cents'],
      importProfiles: [isProfiles, 'import profiles must be JSON of at most 40000 characters'],
    };

    // The stored row (or null), and its values with blanks filled from the defaults.
    function read() {
      const keys = mapping.HEADERS.Settings;
      const rows = repo.readColumns(TAB, keys);
      const row = rows.find((r) => r.currency !== '') || rows[0] || null;
      const defaults = mapping.seedData().settings;
      const values = {};
      for (const key of keys) {
        const stored = row ? row[key] : '';
        values[key] = stored === '' || stored === null ? defaults[key] : stored;
      }
      return { row, values };
    }

    // Read from the Users tab under the lock: ctx.user is from before it, and may be out of date.
    function isStillOwner(email) {
      const users = repo.readColumns('Users', mapping.HEADERS.Users);
      const user = mapping.findUserByEmail(users, email);
      return Boolean(user) && user.active && user.role === 'owner';
    }

    // importProfiles is optional in the client's Settings type: an empty cell is left out.
    function present(values) {
      const { importProfiles, ...rest } = values;
      return importProfiles ? { ...rest, importProfiles } : rest;
    }

    function write(row, next) {
      if (row) repo.updateRow(TAB, row.rowIndex, next);
      else repo.append(TAB, [next]);
      return present(next);
    }

    // A bank is named by the header line of its file, as a JSON list.
    function isBank(value) {
      try {
        const headers = JSON.parse(value);
        return Array.isArray(headers) && headers.every((h) => typeof h === 'string');
      } catch (_) {
        return false;
      }
    }

    // Stored text that holds no profiles is replaced.
    function storedProfiles(text) {
      try {
        const value = JSON.parse(text);
        return isObject(value) ? value : {};
      } catch (_) {
        return {};
      }
    }

    return {
      getSettings() {
        return present(read().values);
      },

      // Takes a patch. Only values that differ from the stored ones count as changes, so a member
      // may send the owner-only settings back unchanged.
      saveSettings(patch, ctx) {
        check(isObject(patch) && Object.keys(patch).length > 0, 'settings are required');
        const keys = Object.keys(patch);
        check(
          keys.every((key) => Object.prototype.hasOwnProperty.call(rules, key)),
          `Only ${Object.keys(rules).join(', ')} can be saved`,
        );

        lock.waitLock(LOCK_WAIT_MS);
        try {
          const { row, values } = read();
          const changed = keys.filter((key) => patch[key] !== values[key]);
          if (changed.some((key) => OWNER_ONLY.includes(key)) && !isStillOwner(ctx.user.email)) {
            throw errors.forbidden('Only the owner can change this setting');
          }
          for (const key of changed) {
            const [isValid, message] = rules[key];
            check(isValid(patch[key]), message);
          }
          if (changed.length === 0) return present(values);

          const next = { ...values };
          for (const key of changed) next[key] = patch[key];
          return write(row, next);
        } finally {
          lock.releaseLock();
        }
      },

      // Adds or replaces one bank's mapping. Merged here, so that two people saving at once
      // cannot drop each other's.
      saveImportProfile(payload) {
        const { bank, profile } = isObject(payload) ? payload : {};
        check(isBank(bank), 'bank is missing or malformed');
        check(isObject(profile), 'profile is required');

        lock.waitLock(LOCK_WAIT_MS);
        try {
          const { row, values } = read();
          const importProfiles = JSON.stringify({ ...storedProfiles(values.importProfiles), [bank]: profile });
          if (importProfiles === values.importProfiles) return present(values);
          check(isProfiles(importProfiles), rules.importProfiles[1]);
          return write(row, { ...values, importProfiles });
        } finally {
          lock.releaseLock();
        }
      },
    };
  }

  return { makeSettingsHandlers };
})();

if (typeof module !== 'undefined') module.exports = { Settings };
