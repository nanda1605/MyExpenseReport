const { Handlers } = require('./handlers.js');
const { Router } = require('./router.js');

const OWNER = { email: 'owner@example.com', displayName: 'Owner', role: 'owner', color: '#0f766e', active: true };
const MEMBER = { email: 'member@example.com', displayName: 'Member', role: 'member', color: '#1d4ed8', active: true };
const FORMER = { email: 'former@example.com', displayName: 'Former', role: 'member', color: '#b91c1c', active: false };

const build = () => Handlers.build({ users: { list: () => [OWNER, MEMBER, FORMER] } });

describe('Handlers.build', () => {
  it('registers the built-in actions', () => {
    expect(Object.keys(build()).sort()).toEqual(['getMe', 'listUsers']);
  });

  it('getMe returns the caller profile without the active flag', () => {
    expect(build().getMe(undefined, { user: MEMBER })).toEqual({
      email: MEMBER.email,
      displayName: MEMBER.displayName,
      role: 'member',
      color: MEMBER.color,
    });
  });

  it('listUsers gives a member the active users only, without role or active', () => {
    expect(build().listUsers(undefined, { user: MEMBER })).toEqual([
      { email: OWNER.email, displayName: OWNER.displayName, color: OWNER.color },
      { email: MEMBER.email, displayName: MEMBER.displayName, color: MEMBER.color },
    ]);
  });

  it('listUsers gives an owner every row with role and active', () => {
    expect(build().listUsers(undefined, { user: OWNER })).toEqual([
      { email: OWNER.email, displayName: OWNER.displayName, color: OWNER.color, role: 'owner', active: true },
      { email: MEMBER.email, displayName: MEMBER.displayName, color: MEMBER.color, role: 'member', active: true },
      { email: FORMER.email, displayName: FORMER.displayName, color: FORMER.color, role: 'member', active: false },
    ]);
  });

  it('serves the built-ins through the router', () => {
    const deps = { verifyToken: () => ({ email: OWNER.email }), getUser: () => OWNER };
    expect(Router.route({ action: 'getMe', token: 't' }, build(), deps)).toEqual({
      ok: true,
      data: { email: OWNER.email, displayName: 'Owner', role: 'owner', color: OWNER.color },
    });
  });
});
