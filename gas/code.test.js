// Runs doPost the way Apps Script does: one shared global scope, no `module`, files loaded in
// an order that is not dependency order. Catches a load-order ReferenceError in Node.
const { pushedFiles, loadAppsScript, FakeSpreadsheet, authServices, googleSays, TOKEN } = require('./test/appsScript.js');

const USERS = [
  ['email', 'displayName', 'role', 'color', 'active'],
  ['owner@example.com', 'Owner', 'owner', '#0f766e', true],
  ['member@example.com', 'Member', 'member', '#1d4ed8', 'TRUE'],
  ['former@example.com', 'Former', 'member', '#b91c1c', false],
  ['', '', '', '', ''], // a cleared row inside the data range
];

function sheetWithUsers() {
  const spreadsheet = new FakeSpreadsheet();
  spreadsheet.insertSheet('Users').getRange(1, 1, USERS.length, 5).setValues(USERS);
  return spreadsheet;
}

// google: what the fake tokeninfo answers (Google rejects the token by default).
function load(order, { google = googleSays(400), clientId, spreadsheet = sheetWithUsers(), services } = {}) {
  return loadAppsScript({ order, spreadsheet, globals: services || authServices({ clientId, google }) });
}

const signedInAs = (email) => ({ google: googleSays(200, { email }) });

describe.each([
  ['alphabetical', pushedFiles()],
  ['reversed', pushedFiles().reverse()],
])('doPost with files loaded in %s order', (_, order) => {
  const getMe = JSON.stringify({ action: 'getMe', token: TOKEN });
  const listUsers = JSON.stringify({ action: 'listUsers', token: TOKEN });

  it('returns VALIDATION for a body that is not JSON', () => {
    expect(load(order).post('{oops')).toEqual({
      ok: false,
      error: { code: 'VALIDATION', message: 'Request body is not valid JSON' },
    });
  });

  it('returns VALIDATION when there is no body', () => {
    expect(load(order).post(undefined).error.code).toBe('VALIDATION');
  });

  it('still answers with the envelope when the result cannot be turned into JSON', () => {
    const gas = load(order);
    gas.run('Router.route = () => { const loop = {}; loop.self = loop; return loop; };');
    expect(gas.post(getMe)).toEqual({ ok: false, error: { code: 'INTERNAL', message: 'Internal error' } });
  });

  describe('sign-in (task 1.4)', () => {
    it('returns UNAUTHENTICATED when Google rejects the token', () => {
      expect(load(order).post(getMe).error.code).toBe('UNAUTHENTICATED');
    });

    // FORBIDDEN, not UNAUTHENTICATED, shows the token passed: the stranger is not in the Users tab.
    it('verifies a good token once, then uses the cache', () => {
      const google = googleSays(200);
      const gas = load(order, { google });
      expect(gas.post(getMe).error.code).toBe('FORBIDDEN');
      expect(gas.post(getMe).error.code).toBe('FORBIDDEN');
      expect(google.calls).toEqual([
        {
          url: 'https://oauth2.googleapis.com/tokeninfo',
          options: expect.objectContaining({ method: 'post', muteHttpExceptions: true }),
        },
      ]);
      expect(google.calls[0].options.payload.id_token).toBe(TOKEN);
    });

    it('returns INTERNAL, not a sign-out, when Google is unavailable', () => {
      expect(load(order, { google: googleSays(503) }).post(getMe).error.code).toBe('INTERNAL');
    });

    it('returns INTERNAL when a service needed for sign-in fails', () => {
      const services = authServices({ google: googleSays(200) });
      services.CacheService.getScriptCache = () => {
        throw new Error('CacheService is down');
      };
      expect(load(order, { services }).post(getMe).error.code).toBe('INTERNAL');
    });

    it('rejects every token when the CLIENT_ID script property is missing', () => {
      const gas = load(order, { clientId: null, google: googleSays(200, { aud: undefined }) });
      expect(gas.post(getMe).error.code).toBe('UNAUTHENTICATED');
    });
  });

  describe('transactions (task 2.2)', () => {
    const request = (action, payload) => JSON.stringify({ action, token: TOKEN, payload });
    const entry = {
      id: '11111111-1111-4111-8111-111111111111',
      date: '2026-03-01',
      type: 'expense',
      amountCents: 1234,
      category: 'food',
      note: '=1+1',
    };
    const month = { from: '2026-03-01', to: '2026-03-31' };

    const seeded = () => {
      const gas = load(order, { ...signedInAs('member@example.com') });
      gas.run('seedSheet()');
      gas.locks.length = 0;
      return gas;
    };

    it('adds, lists, updates and deletes through doPost', () => {
      const gas = seeded();
      expect(gas.post(request('addTransaction', entry)).data).toMatchObject({ createdBy: 'member@example.com' });
      expect(gas.post(request('listTransactions', month)).data).toEqual([expect.objectContaining(entry)]);
      expect(gas.post(request('updateTransaction', { id: entry.id, patch: { amountCents: 99 } })).data.amountCents).toBe(99);
      expect(gas.post(request('deleteTransaction', { id: entry.id })).ok).toBe(true);
      expect(gas.post(request('listTransactions', month)).data).toEqual([]);
    });

    it('does not open the Sheet for a request without a token', () => {
      const gas = load(order);
      gas.run('SpreadsheetApp.getActive = () => { throw new Error("opened the Sheet"); };');
      expect(gas.post(JSON.stringify({ action: 'listTransactions' })).error.code).toBe('UNAUTHENTICATED');
    });

    // Sheets buffers writes, so they must be flushed before another request gets the lock.
    it('flushes the write before releasing the lock', () => {
      const gas = seeded();
      gas.post(request('addTransaction', entry));
      expect(gas.locks).toEqual(['lock', 'flush', 'release']);
    });

    it('answers VALIDATION through the envelope', () => {
      expect(seeded().post(request('addTransaction', { ...entry, amountCents: 0 })).error.code).toBe('VALIDATION');
    });
  });

  describe('categories and settings (task 2.3)', () => {
    const request = (action, payload) => JSON.stringify({ action, token: TOKEN, payload });
    const seeded = () => {
      const gas = load(order, { ...signedInAs('member@example.com') });
      gas.run('seedSheet()');
      return gas;
    };

    it('lists and saves categories through doPost', () => {
      const gas = seeded();
      expect(gas.post(request('listCategories')).data).toHaveLength(24);
      expect(gas.post(request('saveCategory', { id: 'food', name: 'Eating out' })).data.name).toBe('Eating out');
      expect(gas.post(request('listCategories')).data.map((c) => c.name)).toContain('Eating out');
    });

    it('reads and saves settings through doPost, refusing a member the opening balance', () => {
      const gas = seeded();
      expect(gas.post(request('getSettings')).data.openingBalanceCents).toBe(0);
      expect(gas.post(request('saveSettings', { importProfiles: '{}' })).data.importProfiles).toBe('{}');
      expect(gas.post(request('saveSettings', { openingBalanceCents: 100 })).error.code).toBe('FORBIDDEN');
    });
  });

  describe('rules, imports, balance and users (task 2.3b)', () => {
    const request = (action, payload) => JSON.stringify({ action, token: TOKEN, payload });
    const seeded = (email) => {
      const gas = load(order, { ...signedInAs(email) });
      gas.run('seedSheet()');
      return gas;
    };

    it('serves rules, imports and the balance through doPost', () => {
      const gas = seeded('member@example.com');
      const { data } = gas.post(request('saveRule', { pattern: 'LIDL', category: 'groceries' }));
      expect(gas.post(request('listRules')).data).toEqual([data]);
      expect(gas.post(request('deleteRule', { id: data.id })).ok).toBe(true);
      expect(gas.post(request('listImports')).data).toEqual([]);
      expect(gas.post(request('getBalanceBefore', { date: '2026-03-01' })).data).toEqual({ cents: 0 });
    });

    it('imports a file and undoes it', () => {
      const gas = seeded('member@example.com');
      const batchId = 'bbbbbbbb-1111-4111-8111-111111111111';
      const row = { date: '2026-03-01', note: '=LIDL', amountCents: 1234, type: 'expense', category: 'groceries' };
      const added = gas.post(request('bulkAddTransactions', { batchId, filename: 'march.csv', rows: [row, row] }));
      expect(added.data).toEqual({ batchId, added: 2, skipped: 0 });
      expect(gas.post(request('listImports')).data).toMatchObject([{ batchId, rowCount: 2, status: 'active' }]);
      expect(gas.post(request('undoImport', { batchId })).data).toEqual({ removed: 2 });
      expect(gas.post(request('listTransactions', { from: '2026-03-01', to: '2026-03-31' })).data).toEqual([]);
    });

    // Sheets would otherwise run "=…" as a formula and swallow a leading apostrophe.
    it.each(['=LIDL', "'quoted", '=1+1', "'=x"])('gives back the rule pattern %j as typed, also after a change', (pattern) => {
      const gas = seeded('member@example.com');
      const { data } = gas.post(request('saveRule', { pattern, category: 'groceries' }));
      gas.post(request('saveRule', { id: data.id, order: 3 }));
      expect(gas.post(request('listRules')).data).toEqual([{ ...data, order: 3 }]);
    });

    it('lets an owner add a person, who is then let in', () => {
      const spreadsheet = sheetWithUsers();
      const added = { email: 'partner@example.com', displayName: 'Partner' };
      const stranger = load(order, { spreadsheet, ...signedInAs(added.email) });
      const getMe = request('getMe');
      expect(stranger.post(getMe).error.code).toBe('FORBIDDEN');
      load(order, { spreadsheet, ...signedInAs('owner@example.com') }).post(request('saveUser', added));
      expect(stranger.post(getMe).data.displayName).toBe('Partner');
    });

    it('refuses a member saving a user', () => {
      const gas = load(order, { ...signedInAs('member@example.com') });
      expect(gas.post(request('saveUser', { email: 'x@example.com', displayName: 'X' })).error.code).toBe('FORBIDDEN');
    });
  });

  describe('the Users tab (task 1.5)', () => {
    it('getMe finds the caller in the Users tab, whatever the case of the email', () => {
      expect(load(order, signedInAs('Member@Example.COM')).post(getMe)).toEqual({
        ok: true,
        data: { email: 'member@example.com', displayName: 'Member', role: 'member', color: '#1d4ed8' },
      });
    });

    it('[US-4] refuses a signed-in account that is not in the Users tab', () => {
      expect(load(order, signedInAs('stranger@example.com')).post(getMe).error.code).toBe('FORBIDDEN');
    });

    it('[US-4] refuses a deactivated user', () => {
      expect(load(order, signedInAs('former@example.com')).post(getMe).error.code).toBe('FORBIDDEN');
    });

    it('listUsers reads the Users tab and skips cleared rows', () => {
      const users = load(order, signedInAs('owner@example.com')).post(listUsers).data;
      expect(users.map((u) => [u.email, u.active])).toEqual([
        ['owner@example.com', true],
        ['member@example.com', true],
        ['former@example.com', false],
      ]);
    });

    it('answers INTERNAL, not FORBIDDEN, when the Users tab is missing', () => {
      const gas = load(order, { ...signedInAs('owner@example.com'), spreadsheet: new FakeSpreadsheet() });
      expect(gas.post(getMe).error.code).toBe('INTERNAL');
    });
  });
});
