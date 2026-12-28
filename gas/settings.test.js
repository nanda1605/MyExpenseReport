const { Settings } = require('./settings.js');
const { Users } = require('./users.js');
const { Sheets } = require('./sheets.js');
const { Router } = require('./router.js');
const { lockedRepo, thrownCode } = require('./test/memoryRepo.js');

const owner = { user: { email: 'owner@example.com', role: 'owner' } };
const member = { user: { email: 'member@example.com', role: 'member' } };

const STORED = { currency: 'EUR', locale: 'de-DE', weekStart: 1, openingBalanceCents: 5000, importProfiles: '' };
const RETURNED = { currency: 'EUR', locale: 'de-DE', weekStart: 1, openingBalanceCents: 5000 };
const PROFILES = JSON.stringify({ bank: { date: 'Buchung' } });

const USERS = [
  { email: 'owner@example.com', displayName: 'Owner', role: 'owner', active: true },
  { email: 'member@example.com', displayName: 'Member', role: 'member', active: true },
  { email: 'second@example.com', displayName: 'Second', role: 'owner', active: true },
];

function setup(row = STORED) {
  const world = lockedRepo();
  if (row) world.seed('Settings', [row]);
  world.seed('Users', USERS);
  const handlers = Settings.makeSettingsHandlers({ repo: world.repo, lock: world.lock, mapping: Sheets, errors: Router.errors });
  return { ...world, handlers, rows: () => world.stored('Settings') };
}

describe('getSettings', () => {
  it('returns the settings, leaving out empty import profiles', () => {
    expect(setup().handlers.getSettings()).toEqual(RETURNED);
    expect(setup({ ...STORED, importProfiles: PROFILES }).handlers.getSettings()).toEqual({ ...RETURNED, importProfiles: PROFILES });
  });

  it.each([
    ['no row', null],
    ['a cleared row', {}],
  ])('returns the defaults for %s', (_, row) => {
    expect(setup(row).handlers.getSettings()).toEqual({ ...RETURNED, openingBalanceCents: 0 });
  });
});

describe('saveSettings', () => {
  it('lets an owner change the opening balance, also below zero', () => {
    const { handlers, rows, log } = setup();
    expect(handlers.saveSettings({ openingBalanceCents: -250 }, owner)).toEqual({ ...RETURNED, openingBalanceCents: -250 });
    expect(rows()).toEqual([{ ...STORED, openingBalanceCents: -250 }]);
    expect(log).toEqual(['lock 30000', 'release']);
  });

  it('lets a member save import profiles alone', () => {
    const { handlers, rows } = setup();
    expect(handlers.saveSettings({ importProfiles: PROFILES }, member)).toEqual({ ...RETURNED, importProfiles: PROFILES });
    expect(rows()).toEqual([{ ...STORED, importProfiles: PROFILES }]);
  });

  it('counts only changed values, so a member may send the whole settings back', () => {
    const { handlers, rows } = setup();
    handlers.saveSettings({ ...RETURNED, importProfiles: PROFILES }, member);
    expect(rows()).toEqual([{ ...STORED, importProfiles: PROFILES }]);
  });

  it.each([
    ['currency', 'USD'],
    ['locale', 'en-GB'],
    ['weekStart', 0],
    ['openingBalanceCents', 1],
  ])('refuses a member changing %s, and saves nothing', (key, value) => {
    const { handlers, rows } = setup();
    expect(thrownCode(() => handlers.saveSettings({ importProfiles: PROFILES, [key]: value }, member))).toBe('FORBIDDEN');
    expect(rows()).toEqual([STORED]);
  });

  it.each([
    ['another currency', { currency: 'USD' }],
    ['another locale', { locale: 'en-GB' }],
    ['a Sunday week start', { weekStart: 0 }],
    ['a fractional balance', { openingBalanceCents: 1.5 }],
    ['a text balance', { openingBalanceCents: '100' }],
    ['profiles that are not JSON', { importProfiles: '{oops' }],
    ['profiles that are not text', { importProfiles: {} }],
    ['profiles too long for a cell', { importProfiles: JSON.stringify('x'.repeat(45000)) }],
    ['an unknown setting', { theme: 'dark' }],
    ['an empty patch', {}],
  ])('rejects %s', (_, patch) => {
    const { handlers, rows } = setup();
    expect(thrownCode(() => handlers.saveSettings(patch, owner))).toBe('VALIDATION');
    expect(rows()).toEqual([STORED]);
  });

  it.each([undefined, null, 'text', []])('rejects the payload %j', (payload) => {
    expect(thrownCode(() => setup().handlers.saveSettings(payload, owner))).toBe('VALIDATION');
  });

  it('writes nothing when nothing changes', () => {
    const { handlers, repo } = setup();
    repo.updateRow = () => {
      throw new Error('wrote');
    };
    expect(handlers.saveSettings({ openingBalanceCents: 5000 }, member)).toEqual(RETURNED);
  });

  it('adds the row when the tab has none', () => {
    const { handlers, rows } = setup(null);
    handlers.saveSettings({ openingBalanceCents: 100 }, owner);
    expect(rows()).toEqual([{ ...STORED, openingBalanceCents: 100 }]);
  });

  it.each([
    ['demoted', { role: 'member' }],
    ['deactivated', { active: false }],
  ])('refuses an owner who was %s while waiting for the lock', (_, change) => {
    const { handlers, repo, lock, rows, state } = setup();
    const users = Users.makeUserHandlers({ repo, lock, mapping: Sheets, errors: Router.errors });
    const second = { user: { email: 'second@example.com', role: 'owner' } };
    state.onWait = () => users.saveUser({ email: owner.user.email, ...change }, second);
    expect(thrownCode(() => handlers.saveSettings({ openingBalanceCents: 9 }, owner))).toBe('FORBIDDEN');
    expect(rows()).toEqual([STORED]);
  });

  // A member saving profiles must not put back the balance the owner just changed.
  it('reads inside the lock', () => {
    const { handlers, rows, state } = setup();
    state.onWait = () => handlers.saveSettings({ openingBalanceCents: 9 }, owner);
    handlers.saveSettings({ importProfiles: PROFILES }, member);
    expect(rows()).toEqual([{ ...STORED, openingBalanceCents: 9, importProfiles: PROFILES }]);
  });
});

describe('saveImportProfile', () => {
  const lidl = JSON.stringify(['Datum', 'Betrag']);
  const other = JSON.stringify(['Date', 'Amount']);
  const profiles = (rows) => JSON.parse(rows()[0].importProfiles);

  it('adds one bank to what is stored now, so that another member\'s bank is kept', () => {
    const { handlers, rows, log } = setup();
    handlers.saveImportProfile({ bank: lidl, profile: { a: 1 } }, owner);
    const saved = handlers.saveImportProfile({ bank: other, profile: { b: 2 } }, member);
    expect(profiles(rows)).toEqual({ [lidl]: { a: 1 }, [other]: { b: 2 } });
    expect(saved.importProfiles).toBe(rows()[0].importProfiles);
    expect(rows()[0].openingBalanceCents).toBe(5000);
    expect(log).toEqual(['lock 30000', 'release', 'lock 30000', 'release']);
  });

  it.each(['', '{oops', '[1]', 'null'])('replaces stored text that holds no profiles: %s', (stored) => {
    const { handlers, rows } = setup({ ...STORED, importProfiles: stored });
    handlers.saveImportProfile({ bank: lidl, profile: { a: 1 } }, member);
    expect(profiles(rows)).toEqual({ [lidl]: { a: 1 } });
  });

  it.each([
    ['no payload', undefined],
    ['a bank that is not a header line', { bank: '__proto__', profile: {} }],
    ['a profile that is not an object', { bank: lidl, profile: 'x' }],
    ['more than a cell holds', { bank: lidl, profile: { a: 'x'.repeat(40000) } }],
  ])('refuses %s, and saves nothing', (_, payload) => {
    const { handlers, rows } = setup();
    expect(thrownCode(() => handlers.saveImportProfile(payload, member))).toBe('VALIDATION');
    expect(rows()).toEqual([STORED]);
  });
});
