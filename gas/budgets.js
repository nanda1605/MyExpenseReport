// Budget actions: an amount per expense category, for every month ('default') or for one month.
// An amount of 0 stands for no budget. Pure: repo, lock and error builders are injected.
const Budgets = (() => {
  const LOCK_WAIT_MS = 30000;
  const TAB = 'Budgets';
  const FIELDS = ['category', 'month', 'amount']; // Sheet headers; `amount` is amountCents in objects

  const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

  function makeBudgetHandlers({ repo, lock, errors }) {
    function check(condition, message) {
      if (!condition) throw errors.validation(message);
    }

    const readAll = () => repo.readColumns(TAB, FIELDS, (b) => b.category !== '' && b.month !== '');

    const toBudget = ({ category, month, amountCents }) => ({ category, month, amountCents: amountCents === null ? 0 : amountCents });

    // The tab has no id column: a budget is its category and month.
    const same = (a, b) => a.category === b.category && a.month === b.month;

    const isExpenseCategory = (id) =>
      repo.readColumns('Categories', ['id', 'type'], (c) => c.id === id && c.type === 'expense').length > 0;

    return {
      // Of two rows for one category and month, as made by hand, the first counts: it is saved to.
      getBudgets() {
        const all = readAll();
        return all.filter((row, i) => all.findIndex((other) => same(row, other)) === i).map(toBudget);
      },

      // Creates the budget of a category and month, or changes its amount.
      saveBudget(payload) {
        check(isObject(payload), 'A budget is required');
        const { category, month, amountCents } = payload;
        check(typeof category === 'string' && category !== '' && isExpenseCategory(category), 'unknown expense category');
        check(typeof month === 'string' && /^(default|\d{4}-(0[1-9]|1[0-2]))$/.test(month), "month must be YYYY-MM or 'default'");
        check(Number.isSafeInteger(amountCents) && amountCents >= 0, 'amount must be 0 or more, in cents');
        const budget = { category, month, amountCents };

        lock.waitLock(LOCK_WAIT_MS);
        try {
          const existing = readAll().find((row) => same(row, budget));
          if (existing) repo.updateRow(TAB, existing.rowIndex, budget);
          else repo.append(TAB, [budget]);
          return budget;
        } finally {
          lock.releaseLock();
        }
      },
    };
  }

  return { makeBudgetHandlers };
})();

if (typeof module !== 'undefined') module.exports = { Budgets };
