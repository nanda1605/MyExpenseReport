const { Router } = require('./router.js');

const OWNER = { email: 'owner@example.com', displayName: 'Owner', role: 'owner', color: '#0f766e', active: true };

function setup(overrides = {}) {
  const calls = [];
  const handlers = {
    echo: (payload, ctx) => {
      calls.push({ payload, ctx });
      return { echoed: payload };
    },
    ...overrides.handlers,
  };
  const deps = {
    verifyToken: (token) => {
      if (token !== 'good-token') throw new Error('bad token');
      return { email: OWNER.email, name: OWNER.displayName };
    },
    getUser: (email) => (email === OWNER.email ? OWNER : null),
    ...overrides.deps,
  };
  return { calls, handlers, deps };
}

const request = (fields) => ({ action: 'echo', token: 'good-token', payload: { a: 1 }, ...fields });

describe('ok and fail', () => {
  it('build the response envelope', () => {
    expect(Router.ok({ x: 1 })).toEqual({ ok: true, data: { x: 1 } });
    expect(Router.fail('VALIDATION', 'nope')).toEqual({ ok: false, error: { code: 'VALIDATION', message: 'nope' } });
  });

  it('turns undefined data into null so it survives JSON', () => {
    expect(Router.ok(undefined)).toEqual({ ok: true, data: null });
  });
});

describe('route', () => {
  it('calls the handler with the payload and the full Users row', () => {
    const { calls, handlers, deps } = setup();
    expect(Router.route(request(), handlers, deps)).toEqual({ ok: true, data: { echoed: { a: 1 } } });
    expect(calls).toEqual([{ payload: { a: 1 }, ctx: { user: OWNER } }]);
  });

  it.each([undefined, null, '', 42])('rejects a missing or non-string token (%j) as UNAUTHENTICATED', (token) => {
    const { calls, handlers, deps } = setup();
    expect(Router.route(request({ token }), handlers, deps).error.code).toBe('UNAUTHENTICATED');
    expect(calls).toEqual([]);
  });

  it('maps a token that fails verification to UNAUTHENTICATED', () => {
    const { calls, handlers, deps } = setup();
    expect(Router.route(request({ token: 'forged' }), handlers, deps).error.code).toBe('UNAUTHENTICATED');
    expect(calls).toEqual([]);
  });

  it('[US-4] rejects a verified account that is not in Users, without calling the handler', () => {
    const { calls, handlers, deps } = setup({
      deps: { verifyToken: () => ({ email: 'stranger@example.com', name: 'Stranger' }) },
    });
    expect(Router.route(request(), handlers, deps).error.code).toBe('FORBIDDEN');
    expect(calls).toEqual([]);
  });

  it('[US-4] rejects an inactive user, without calling the handler', () => {
    const { calls, handlers, deps } = setup({ deps: { getUser: () => ({ ...OWNER, active: false }) } });
    expect(Router.route(request(), handlers, deps).error.code).toBe('FORBIDDEN');
    expect(calls).toEqual([]);
  });

  it('authenticates before looking up the action, so callers cannot probe the action list', () => {
    const { handlers, deps } = setup();
    expect(Router.route(request({ action: 'nope', token: undefined }), handlers, deps).error.code).toBe(
      'UNAUTHENTICATED',
    );
    expect(Router.route(request({ action: 'nope', token: 'forged' }), handlers, deps).error.code).toBe(
      'UNAUTHENTICATED',
    );
    const stranger = { ...deps, getUser: () => null };
    expect(Router.route(request({ action: 'nope' }), handlers, stranger).error.code).toBe('FORBIDDEN');
  });

  it.each(['nope', 'constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    'rejects an unknown action (%j) for an authorised user',
    (action) => {
      const { handlers, deps } = setup();
      expect(Router.route(request({ action }), handlers, deps)).toEqual({
        ok: false,
        error: { code: 'UNKNOWN_ACTION', message: `Unknown action: ${action}` },
      });
    },
  );

  it.each([
    ['validation', 'VALIDATION'],
    ['forbidden', 'FORBIDDEN'],
    ['notFound', 'NOT_FOUND'],
  ])('passes a typed error from Router.errors.%s through as %s', (builder, code) => {
    const { handlers, deps } = setup({
      handlers: {
        echo: () => {
          throw Router.errors[builder]('bad input');
        },
      },
    });
    expect(Router.route(request(), handlers, deps)).toEqual({ ok: false, error: { code, message: 'bad input' } });
  });

  it('turns any other handler error into INTERNAL without leaking its message or stack', () => {
    const logged = [];
    const secret = new Error('Sheet "Transactions" not found at line 12');
    const { handlers, deps } = setup({
      handlers: {
        echo: () => {
          throw secret;
        },
      },
      deps: { logError: (err) => logged.push(err) },
    });
    const result = Router.route(request(), handlers, deps);
    expect(result).toEqual({ ok: false, error: { code: 'INTERNAL', message: 'Internal error' } });
    expect(JSON.stringify(result)).not.toMatch(/Transactions|line 12|at /);
    expect(logged).toEqual([secret]);
  });

  it('passes through a plain {code, message} thrown by a handler, as the plan describes', () => {
    const { handlers, deps } = setup({
      handlers: {
        echo: () => {
          throw { code: 'VALIDATION', message: 'amount must be > 0' };
        },
      },
    });
    expect(Router.route(request(), handlers, deps)).toEqual({
      ok: false,
      error: { code: 'VALIDATION', message: 'amount must be > 0' },
    });
  });

  it.each([
    ['a code outside the allowed list', { code: 'ENOENT', message: 'no such file /secret/path' }],
    ['a client-meaningful code a handler must not send', { code: 'UNAUTHENTICATED', message: 'x' }],
    ['a non-string message', { code: 'VALIDATION', message: { stack: 'at line 12' } }],
    ['a thrown string', 'VALIDATION'],
    ['a thrown null', null],
  ])('turns an error with %s into INTERNAL', (_, thrown) => {
    const { handlers, deps } = setup({
      handlers: {
        echo: () => {
          throw thrown;
        },
      },
    });
    expect(Router.route(request(), handlers, deps)).toEqual({
      ok: false,
      error: { code: 'INTERNAL', message: 'Internal error' },
    });
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['no email', { name: 'No Email' }],
    ['an empty email', { email: '' }],
    ['a non-string email', { email: 42 }],
  ])('treats a verified identity with %s as UNAUTHENTICATED', (_, identity) => {
    const { calls, handlers, deps } = setup({ deps: { verifyToken: () => identity, getUser: () => OWNER } });
    expect(Router.route(request(), handlers, deps).error.code).toBe('UNAUTHENTICATED');
    expect(calls).toEqual([]);
  });

  it('turns an UNAVAILABLE verification failure into a logged, retryable INTERNAL', () => {
    const logged = [];
    const outage = Object.assign(new Error('tokeninfo returned HTTP 503'), { code: 'UNAVAILABLE' });
    const { calls, handlers, deps } = setup({
      deps: {
        verifyToken: () => {
          throw outage;
        },
        logError: (err) => logged.push(err),
      },
    });
    expect(Router.route(request(), handlers, deps)).toEqual({
      ok: false,
      error: { code: 'INTERNAL', message: 'Internal error' },
    });
    expect(logged).toEqual([outage]);
    expect(calls).toEqual([]);
  });

  it('turns a failure looking up the user into INTERNAL', () => {
    const { calls, handlers, deps } = setup({
      deps: {
        getUser: () => {
          throw new Error('Sheets quota');
        },
      },
    });
    expect(Router.route(request(), handlers, deps)).toEqual({
      ok: false,
      error: { code: 'INTERNAL', message: 'Internal error' },
    });
    expect(calls).toEqual([]);
  });
});

describe('parseRequest', () => {
  it('reads action, token and payload', () => {
    expect(Router.parseRequest('{"action":"getMe","token":"t","payload":{"a":1}}')).toEqual({
      action: 'getMe',
      token: 't',
      payload: { a: 1 },
    });
  });

  it.each([
    ['invalid JSON', '{not json'],
    ['an empty body', ''],
    ['a JSON array', '[]'],
    ['a JSON string', '"getMe"'],
    ['null', 'null'],
    ['a missing action', '{"token":"t"}'],
    ['an empty action', '{"action":"","token":"t"}'],
    ['a non-string action', '{"action":1,"token":"t"}'],
  ])('throws a VALIDATION error for %s', (_, text) => {
    expect(() => Router.parseRequest(text)).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
  });

  it('throws a VALIDATION error when there is no body at all', () => {
    expect(() => Router.parseRequest(undefined)).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
  });
});
