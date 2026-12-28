// Builds the {action: handler} map that Router.route dispatches to. Pure: dependencies are
// injected, and this file references no other module. Later tasks add each module's actions here.
const Handlers = {
  // deps.users.list() -> every Users row as {email, displayName, role, color, active:boolean}
  // deps.factories: one per module, each given {repo, lock, ...shared} and returning its actions.
  build(deps) {
    const { repo, lock, shared = {}, factories = {} } = deps;
    const profile = (u) => ({ email: u.email, displayName: u.displayName, color: u.color });

    const builtIns = {
      getMe: (_payload, ctx) => ({ ...profile(ctx.user), role: ctx.user.role }),

      // Members get the active users (for name chips); an owner also gets role and active
      // for every row (for the Users screen).
      listUsers: (_payload, ctx) => {
        const rows = deps.users.list();
        if (ctx.user.role === 'owner') return rows.map((u) => ({ ...profile(u), role: u.role, active: u.active }));
        return rows.filter((u) => u.active === true).map(profile);
      },
    };

    const modules = Object.values(factories).map((factory) => factory({ repo, lock, ...shared }));
    return Object.assign(builtIns, ...modules);
  },
};

if (typeof module !== 'undefined') module.exports = { Handlers };
