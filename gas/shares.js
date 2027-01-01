// Share actions: the securities held and the trades in them. Apart from the family's
// transactions: nothing here changes a balance. Pure: repo, lock and error builders are injected.
const Shares = (() => {
  const LOCK_WAIT_MS = 30000;
  const SECURITIES = 'Securities';
  const TRADES = 'ShareTrades';
  const SECURITY_FIELDS = ['id', 'name', 'type', 'ticker', 'currency', 'manualPrice', 'quote', 'deleted'];
  const TRADE_FIELDS = [
    'id', 'date', 'securityId', 'kind', 'quantity', 'price', 'fee', 'total', 'account', 'createdBy', 'createdAt',
    'updatedAt', 'deleted',
  ];
  const TYPES = ['stock', 'etf'];
  const CURRENCIES = ['EUR', 'USD'];
  const KINDS = ['buy', 'sell'];
  // It goes into a formula, so nothing else may be in it.
  const TICKER = /^[A-Z]{1,10}:[A-Z0-9.]{1,20}$/;
  const MAX_NAME = 100;
  const MAX_NUMBER = 1e9;
  // Quantities have six decimals. They are added up in whole millionths, which loses nothing.
  const toMillionths = (quantity) => Math.round(quantity * 1e6);

  const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
  const isId = (value) => typeof value === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(value);
  const isName = (value) => typeof value === 'string' && value.trim() !== '' && value.length <= MAX_NAME;
  const isAmount = (value) => typeof value === 'number' && value > 0 && value <= MAX_NUMBER;

  function isDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  // The price in EUR, filled in by Sheets. Empty when there is none. No formula here may take a
  // second argument: a Sheet with a decimal comma separates them with ";", and shows #ERROR! for ",".
  function quoteFormula(ticker, currency) {
    if (ticker === '') return '';
    const rate = currency === 'EUR' ? '' : `*GOOGLEFINANCE("CURRENCY:${currency}EUR")`;
    return `=IFERROR(GOOGLEFINANCE("${ticker}")${rate})`;
  }

  // Whether no sale takes more than is held at that date. Of one day, the purchases come first.
  function covered(trades) {
    const order = (a, b) =>
      a.date.localeCompare(b.date) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind);
    let held = 0;
    for (const trade of [...trades].sort(order)) {
      held += toMillionths(trade.quantity) * (trade.kind === 'buy' ? 1 : -1);
      if (held < 0) return false;
    }
    return true;
  }

  function makeShareHandlers({ repo, lock, errors, now = () => new Date().toISOString() }) {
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

    const readSecurities = () => repo.readColumns(SECURITIES, SECURITY_FIELDS, (s) => s.id !== '');
    const readTrades = () => repo.readColumns(TRADES, TRADE_FIELDS, (t) => t.id !== '');

    const toSecurity = ({ id, name, type, ticker, currency, manualPrice, quote }) => ({
      id, name, type, ticker, currency, manualPrice, quote,
    });
    const toTrade = ({ rowIndex, deleted, createdBy, updatedAt, ...trade }) => trade;

    // The trades of one account in one security, as they would be after a change.
    function checkHolding(trades, { account, securityId }) {
      const holding = trades.filter((t) => !t.deleted && t.account === account && t.securityId === securityId);
      check(covered(holding), `more would be sold than ${account} holds at that date`);
    }

    return {
      listShares() {
        return {
          securities: readSecurities().filter((s) => !s.deleted).map(toSecurity),
          trades: readTrades().filter((t) => !t.deleted).map(toTrade),
        };
      },

      // Creates a security or replaces it. The client sends its own id, so a retry adds nothing.
      saveSecurity(payload) {
        check(isObject(payload), 'A share is required');
        const { id, name, type, ticker = '', currency, manualPrice = null } = payload;
        check(isId(id), 'id is missing or malformed');
        check(isName(name), `name must be 1 to ${MAX_NAME} characters`);
        check(TYPES.includes(type), 'type must be stock or etf');
        check(ticker === '' || TICKER.test(ticker), 'ticker must look like ETR:SAP');
        check(CURRENCIES.includes(currency), 'currency must be EUR or USD');
        check(manualPrice === null || isAmount(manualPrice), 'price must be greater than 0');

        return withLock(() => {
          const existing = readSecurities().find((s) => s.id === id);
          if (existing && existing.deleted) throw errors.notFound('This share was deleted');
          const row = { id, name: name.trim(), type, ticker, currency, manualPrice, quote: null, deleted: false };
          if (existing) repo.updateRow(SECURITIES, existing.rowIndex, row);
          else repo.append(SECURITIES, [row]);
          // Writing the row emptied the cell.
          const { rowIndex } = existing || readSecurities().find((s) => s.id === id);
          repo.setFormula(SECURITIES, rowIndex, 'quote', quoteFormula(ticker, currency));
          return toSecurity(row);
        });
      },

      // Creates a trade or replaces it, under the client's id.
      saveTrade(payload, ctx) {
        check(isObject(payload), 'A trade is required');
        const { id, date, securityId, kind, quantity, price, feeCents, totalCents, account } = payload;
        check(isId(id), 'id is missing or malformed');
        check(isDate(date), 'date must be YYYY-MM-DD');
        check(KINDS.includes(kind), 'type must be buy or sell');
        check(isAmount(quantity) && toMillionths(quantity) > 0, 'quantity must be greater than 0');
        check(isAmount(price), 'price must be greater than 0');
        check(Number.isSafeInteger(feeCents) && feeCents >= 0, 'fee must be 0 or more, in cents');
        check(Number.isSafeInteger(totalCents) && totalCents > 0, 'total must be greater than 0, in cents');
        check(isName(account), 'account is required');

        return withLock(() => {
          check(readSecurities().some((s) => s.id === securityId && !s.deleted), 'unknown share');
          const all = readTrades();
          const existing = all.find((t) => t.id === id);
          if (existing && existing.deleted) throw errors.notFound('This trade was deleted');

          const at = now();
          const row = {
            id, date, securityId, kind, price, feeCents, totalCents,
            quantity: toMillionths(quantity) / 1e6,
            account: account.trim(),
            createdBy: existing ? existing.createdBy : ctx.user.email,
            createdAt: existing ? existing.createdAt : at,
            updatedAt: at,
            deleted: false,
          };
          const after = [...all.filter((t) => t.id !== id), row];
          checkHolding(after, row);
          // Moved to another account or share: what is left behind must still add up.
          if (existing) checkHolding(after, existing);

          if (existing) repo.updateRow(TRADES, existing.rowIndex, row);
          else repo.append(TRADES, [row]);
          return toTrade(row);
        });
      },

      // Soft delete: the row stays, marked.
      deleteTrade(payload) {
        const { id } = isObject(payload) ? payload : {};
        check(isId(id), 'id is missing or malformed');

        return withLock(() => {
          const all = readTrades();
          const existing = all.find((t) => t.id === id);
          if (!existing) throw errors.notFound('No such trade');
          if (!existing.deleted) {
            checkHolding(all.filter((t) => t.id !== id), existing);
            const { rowIndex, ...row } = existing;
            repo.updateRow(TRADES, rowIndex, { ...row, deleted: true, updatedAt: now() });
          }
          return { id };
        });
      },
    };
  }

  return { makeShareHandlers };
})();

if (typeof module !== 'undefined') module.exports = { Shares };
