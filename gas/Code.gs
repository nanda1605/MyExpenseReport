/**
 * @OnlyCurrentDoc
 * Limits the script's spreadsheet access to the Sheet it is bound to: nothing may open or create
 * another spreadsheet (seed.test.js checks this).
 */

// Web App entry point. The only file that ties the modules to Apps Script services.
// Apps Script loads files in no particular order, so nothing here runs at load time:
// the handler map and its dependencies are built on the first request.

function doPost(e) {
  let body;
  try {
    const request = Router.parseRequest(e && e.postData ? e.postData.contents : undefined);
    // Serialise inside the try, so a result that is not valid JSON still gets the envelope
    // instead of Apps Script's HTML error page.
    body = JSON.stringify(Router.route(request, getHandlers_(), getDeps_()));
  } catch (err) {
    if (Router.isTyped(err)) {
      body = JSON.stringify(Router.fail(err.code, err.message));
    } else {
      console.error(err);
      body = JSON.stringify(Router.fail('INTERNAL', 'Internal error'));
    }
  }
  return ContentService.createTextOutput(body).setMimeType(ContentService.MimeType.JSON);
}

let handlers_ = null;
let repo_ = null;

function getHandlers_() {
  if (!handlers_) {
    handlers_ = Handlers.build({
      users: { list: listUsers_ },
      repo: lazyRepo_(),
      lock: getLock_(),
      shared: { txHash: Hash.txHash, exactHash: Hash.exactHash, mapping: Sheets, errors: Router.errors, newId: () => Utilities.getUuid(), RE2JS: RE2Lib.RE2JS },
      factories: {
        transactions: Transactions.makeTransactionHandlers,
        categories: Categories.makeCategoryHandlers,
        settings: Settings.makeSettingsHandlers,
        rules: Rules.makeRuleHandlers,
        imports: Imports.makeImportHandlers,
        balance: Balance.makeBalanceHandlers,
        users: Users.makeUserHandlers,
        budgets: Budgets.makeBudgetHandlers,
        shares: Shares.makeShareHandlers,
      },
    });
  }
  return handlers_;
}

// Opens the Sheet on the first call an action makes, not when the handlers are built: that
// happens before the caller has signed in.
function lazyRepo_() {
  const repo = {};
  for (const method of ['readColumns', 'readRows', 'append', 'updateRow', 'updateRows', 'updateColumn', 'findRowById', 'setFormula']) {
    repo[method] = (...args) => getRepo_()[method](...args);
  }
  return repo;
}

// The script-wide lock every write takes. Sheets buffers writes, so they are flushed before the
// next request is let in.
function getLock_() {
  const lock = LockService.getScriptLock();
  return {
    waitLock: (ms) => lock.waitLock(ms),
    releaseLock: () => {
      try {
        SpreadsheetApp.flush();
      } finally {
        lock.releaseLock();
      }
    },
  };
}

function getDeps_() {
  return {
    verifyToken: (token) => Auth.makeVerifier(AuthGas.bindings())(token),
    getUser: (email) => Sheets.findUserByEmail(listUsers_(), email),
    logError: (err) => console.error(err),
  };
}

// The repository over the Sheet this script is bound to, built on first use.
function getRepo_() {
  if (!repo_) {
    const spreadsheet = SpreadsheetApp.getActive();
    repo_ = Sheets.makeRepo(SheetsRepo.store(spreadsheet), sheetDateFormatter_(spreadsheet));
  }
  return repo_;
}

// Every Users row with an email, as {email, displayName, role, color, active:boolean}.
function listUsers_() {
  return getRepo_()
    .readColumns('Users', Sheets.HEADERS.Users, (u) => u.email.trim() !== '')
    .map(({ rowIndex, ...user }) => user);
}

// Formats a date cell as YYYY-MM-DD in the Sheet's time zone (not the script's, not UTC).
function sheetDateFormatter_(spreadsheet) {
  const tz = spreadsheet.getSpreadsheetTimeZone();
  return (d) => Utilities.formatDate(d, tz, 'yyyy-MM-dd');
}
