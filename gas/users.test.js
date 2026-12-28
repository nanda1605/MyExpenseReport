const { Users } = require('./users.js');
const { Sheets } = require('./sheets.js');
const { Router } = require('./router.js');
const { lockedRepo, thrownCode } = require('./test/memoryRepo.js');

const owner = { user: { email: 'owner@example.com', role: 'owner' } };
const member = { user: { email: 'member@example.com', role: 'member' } };

const user = (overrides) => ({ email: 'owner@example.com', displayName: 'Owner', role: 'owner', color: '#0f766e', active: true, ...overrides });
const partner = user({ email: 'member@example.com', displayName: 'Member', role: 'member', color: '#1d4ed8' });
const NEW = { email: 'new@example.com', displayName: 'New' };

function setup(rows = [user(), partner]) {
  const world = lockedRepo();
  world.seed('Users', rows);
  const handlers = Users.makeUserHandlers({ repo: world.repo, lock: world.lock, mapping: Sheets, errors: Router.errors });
  return { ...world, handlers, rows: () => world.stored('Users') };
}

describe('saveUser', () => {
  it('lets an owner add a member, who then passes the auth gate', () => {
    const { handlers, rows, log } = setup();
    const saved = handlers.saveUser({ email: ' New@Example.com ', displayName: ' New ' }, owner);
    expect(saved).toEqual({ email: 'new@example.com', displayName: 'New', role: 'member', color: '#0f766e', active: true });
    expect(Sheets.findUserByEmail(rows(), 'new@example.com')).toMatchObject({ active: true });
    expect(log).toEqual(['lock 30000', 'release']);
  });

  it('refuses a member', () => {
    const { handlers, rows } = setup();
    expect(thrownCode(() => handlers.saveUser(NEW, member))).toBe('FORBIDDEN');
    expect(rows()).toHaveLength(2);
  });

  it('treats emails that differ only by case as one user, keeping the stored spelling', () => {
    const { handlers, rows } = setup([user(), { ...partner, email: 'Member@Example.com' }]);
    handlers.saveUser({ email: 'MEMBER@example.com', displayName: 'Partner' }, owner);
    expect(rows()).toEqual([user(), { ...partner, email: 'Member@Example.com', displayName: 'Partner' }]);
  });

  it('deactivates and reactivates, changing only the fields sent', () => {
    const { handlers, rows } = setup();
    handlers.saveUser({ email: partner.email, active: false }, owner);
    expect(rows()[1]).toEqual({ ...partner, active: false });
    handlers.saveUser({ email: partner.email, active: true }, owner);
    expect(rows()[1]).toEqual(partner);
  });

  // findUserByEmail prefers an active row, so one left active would keep the person in.
  it('changes every row that has the email', () => {
    const { handlers, rows } = setup([user(), partner, { ...partner, active: false }]);
    handlers.saveUser({ email: partner.email, active: false }, owner);
    expect(rows().slice(1).map((r) => r.active)).toEqual([false, false]);
  });

  it.each([
    ['deactivated', { active: false }],
    ['demoted', { role: 'member' }],
  ])('does not let the last active owner be %s', (_, change) => {
    const { handlers, rows } = setup([user(), partner, user({ email: 'former@example.com', active: false })]);
    expect(thrownCode(() => handlers.saveUser({ email: 'OWNER@example.com', ...change }, owner))).toBe('VALIDATION');
    expect(rows()[0]).toEqual(user());
  });

  it('lets an owner step down once there is another active owner', () => {
    const { handlers, rows } = setup();
    handlers.saveUser({ email: partner.email, role: 'owner' }, owner);
    handlers.saveUser({ email: user().email, role: 'member' }, owner);
    expect(rows().map((r) => r.role)).toEqual(['member', 'owner']);
  });

  it('checks for another owner inside the lock', () => {
    const { handlers, rows, state } = setup([user(), { ...partner, role: 'owner' }]);
    state.onWait = () => handlers.saveUser({ email: partner.email, role: 'member' }, owner);
    expect(thrownCode(() => handlers.saveUser({ email: user().email, role: 'member' }, owner))).toBe('VALIDATION');
    expect(rows()[0].role).toBe('owner');
  });

  it.each([
    ['demoted', { role: 'member' }],
    ['deactivated', { active: false }],
  ])('refuses an owner who was %s while waiting for the lock', (_, change) => {
    const second = { ...partner, role: 'owner' };
    const { handlers, rows, state } = setup([user(), second]);
    state.onWait = () => handlers.saveUser({ email: user().email, ...change }, { user: { email: second.email, role: 'owner' } });
    expect(thrownCode(() => handlers.saveUser(NEW, owner))).toBe('FORBIDDEN');
    expect(rows()).toEqual([{ ...user(), ...change }, second]);
  });

  it('fills the blanks of a row typed in by hand, so it can be saved as listed', () => {
    const { handlers, rows } = setup([user(), { email: 'hand@example.com', displayName: 'Hand' }]);
    handlers.saveUser({ email: 'hand@example.com', displayName: 'Hand', role: '', color: '', active: false }, owner);
    expect(rows()[1]).toEqual({ email: 'hand@example.com', displayName: 'Hand', role: 'member', color: '#0f766e', active: false });
  });

  it.each([
    ['no email', { email: undefined }],
    ['an email without @', { email: 'new.example.com' }],
    ['an email with a space', { email: 'a b@example.com' }],
    ['an over-long email', { email: `${'x'.repeat(250)}@example.com` }],
    ['no name for a new user', { displayName: undefined }],
    ['a blank name', { displayName: '  ' }],
    ['an over-long name', { displayName: 'x'.repeat(51) }],
    ['an unknown role', { role: 'admin' }],
    ['a color that is not #rrggbb', { color: 'red' }],
    ['active that is not true or false', { active: 'yes' }],
  ])('rejects %s', (_, overrides) => {
    const { handlers, rows } = setup();
    expect(thrownCode(() => handlers.saveUser({ ...NEW, ...overrides }, owner))).toBe('VALIDATION');
    expect(rows()).toHaveLength(2);
  });

  it.each([undefined, null, 'text', []])('rejects the payload %j', (payload) => {
    expect(thrownCode(() => setup().handlers.saveUser(payload, owner))).toBe('VALIDATION');
  });
});

describe('addUser', () => {
  it('adds a member', () => {
    const { handlers, rows } = setup();
    expect(handlers.addUser(NEW, owner)).toMatchObject({ email: 'new@example.com', role: 'member', active: true });
    expect(rows()).toHaveLength(3);
  });

  it.each([
    ['a listed email, whatever its case', [user(), partner]],
    ['an inactive one', [user(), { ...partner, active: false }]],
  ])('refuses %s, changing nothing', (_, seeded) => {
    const { handlers, rows } = setup(seeded);
    const add = () => handlers.addUser({ email: 'MEMBER@example.com', displayName: 'Other', color: '#000000' }, owner);
    expect(thrownCode(add)).toBe('VALIDATION');
    expect(rows()).toEqual(seeded);
  });

  it('checks for the email inside the lock', () => {
    const { handlers, rows, state } = setup();
    state.onWait = () => handlers.addUser({ ...NEW, displayName: 'First' }, owner);
    expect(thrownCode(() => handlers.addUser(NEW, owner))).toBe('VALIDATION');
    expect(rows().at(-1).displayName).toBe('First');
  });

  it('refuses a member', () => {
    const { handlers } = setup();
    expect(thrownCode(() => handlers.addUser(NEW, member))).toBe('FORBIDDEN');
  });
});

describe('listAllUsers', () => {
  it('gives an owner every row, inactive ones included', () => {
    const inactive = { ...partner, active: false };
    const { handlers } = setup([user(), {}, inactive]);
    expect(handlers.listAllUsers(undefined, owner)).toEqual([user(), inactive]);
  });

  // Not FORBIDDEN, which the app reads as "this account may not use it at all".
  it('gives anyone else nothing', () => {
    const { handlers } = setup();
    expect(handlers.listAllUsers(undefined, member)).toBeNull();
  });
});
