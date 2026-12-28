// Balance action. Pure: repo, mapping (Sheets) and error builders are injected.
const Balance = (() => {
  const isDay = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

  function isDate(value) {
    if (!isDay(value)) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    // Rejects 2026-02-30, which Date would roll over into March.
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  function makeBalanceHandlers({ repo, mapping, errors }) {
    // The same row the settings actions read: the first with a currency, else the first.
    function openingBalance() {
      const rows = repo.readColumns('Settings', mapping.HEADERS.Settings);
      const row = rows.find((r) => r.currency !== '') || rows[0];
      return (row && row.openingBalanceCents) || 0;
    }

    return {
      // {cents}: the opening balance plus everything dated before `date`. Rows the transaction
      // list could never show (deleted, or without a YYYY-MM-DD date) do not count.
      getBalanceBefore(payload) {
        const date = payload ? payload.date : undefined;
        if (!isDate(date)) throw errors.validation('date must be YYYY-MM-DD');

        const rows = repo.readColumns(
          'Transactions',
          ['date', 'type', 'amount', 'deleted'],
          (t) => !t.deleted && isDay(t.date) && t.date < date,
        );
        let cents = openingBalance();
        for (const { type, amountCents } of rows) {
          if (type === 'income') cents += amountCents || 0;
          else if (type === 'expense') cents -= amountCents || 0;
        }
        return { cents };
      },
    };
  }

  return { makeBalanceHandlers };
})();

if (typeof module !== 'undefined') module.exports = { Balance };
