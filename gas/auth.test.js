const { Auth } = require('./auth.js');

const CLIENT_ID = 'client-123.apps.googleusercontent.com';
const NOW = 1_800_000_000;

// tokeninfo returns every claim as a string.
const claims = (overrides = {}) => ({
  iss: 'https://accounts.google.com',
  aud: CLIENT_ID,
  exp: String(NOW + 3600),
  email: 'owner@example.com',
  email_verified: 'true',
  name: 'Owner',
  ...overrides,
});

// A JWT-shaped string. The signature is Google's business; only the shape and two claims are read locally.
const jwt = (payload) =>
  ['{"alg":"RS256"}', JSON.stringify(payload), 'signature'].map((part) => Buffer.from(part).toString('base64url')).join('.');
const TOKEN = jwt(claims());

const respond = (status, body) => () => ({ status, body: typeof body === 'string' ? body : JSON.stringify(body) });

const verify = (fetchFn, token = TOKEN) => Auth.verifyIdToken(token, CLIENT_ID, fetchFn, NOW);

describe('Auth.verifyIdToken', () => {
  it('returns the identity for a valid token', () => {
    expect(verify(respond(200, claims()))).toEqual({ email: 'owner@example.com', name: 'Owner' });
  });

  // In the body, not the URL: Apps Script caps URLs at 2 KB, and fetch errors quote the URL.
  it('sends the token to tokeninfo in the request body', () => {
    const calls = [];
    verify((url, form) => {
      calls.push({ url, form });
      return respond(200, claims())();
    });
    expect(calls).toEqual([{ url: 'https://oauth2.googleapis.com/tokeninfo', form: { id_token: TOKEN } }]);
  });

  it('reads a payload with non-ASCII claims and base64url characters', () => {
    const token = jwt(claims({ name: 'Zoë ~~~>>>??? Ünal' }));
    expect(verify(respond(200, claims()), token).email).toBe('owner@example.com');
  });

  it.each([
    ['is not a JWT', 'junk'],
    ['has two parts', 'a.b'],
    ['has a payload that is not base64url', 'a.!!!!.c'],
    ['has a payload that is not JSON', `a.${Buffer.from('nope').toString('base64url')}.c`],
    ['has a null payload', jwt(null)],
    ['names another audience', jwt(claims({ aud: 'someone-else' }))],
    ['has already expired', jwt(claims({ exp: NOW }))],
  ])('rejects a token that %s without calling Google', (_, token) => {
    let fetches = 0;
    const fetchFn = () => {
      fetches += 1;
      return respond(200, claims())();
    };
    expect(() => verify(fetchFn, token)).toThrow(expect.not.objectContaining({ code: 'UNAVAILABLE' }));
    expect(fetches).toBe(0);
  });

  it('accepts the issuer without a scheme', () => {
    expect(verify(respond(200, claims({ iss: 'accounts.google.com' }))).email).toBe('owner@example.com');
  });

  it('uses an empty name when the token has none', () => {
    expect(verify(respond(200, claims({ name: undefined }))).name).toBe('');
  });

  it.each([
    ['a wrong audience', claims({ aud: 'someone-else' })],
    ['no audience', claims({ aud: undefined })],
    ['a wrong issuer', claims({ iss: 'https://evil.example.com' })],
    ['an expiry in the past', claims({ exp: String(NOW - 1) })],
    ['an expiry of exactly now', claims({ exp: String(NOW) })],
    ['no expiry', claims({ exp: undefined })],
    ['an unreadable expiry', claims({ exp: 'soon' })],
    ['an unverified email', claims({ email_verified: 'false' })],
    ['no email_verified claim', claims({ email_verified: undefined })],
    ['no email', claims({ email: undefined })],
  ])('rejects %s', (_, body) => {
    expect(() => verify(respond(200, body))).toThrow();
  });

  // UNAVAILABLE means "try again"; anything else means "sign in again".
  it.each([400, 401])('treats HTTP %i as a rejected token', (status) => {
    expect(() => verify(respond(status, claims()))).toThrow(expect.not.objectContaining({ code: 'UNAVAILABLE' }));
  });

  it.each([403, 429, 500, 503])('treats HTTP %i as Google being unavailable', (status) => {
    expect(() => verify(respond(status, claims()))).toThrow(expect.objectContaining({ code: 'UNAVAILABLE' }));
  });

  it.each(['<html>', 'null'])('treats the body %s as Google being unavailable', (body) => {
    expect(() => verify(respond(200, body))).toThrow(expect.objectContaining({ code: 'UNAVAILABLE' }));
  });

  it('reports a failed fetch as unavailable, without the token in the message', () => {
    const fetchFn = () => {
      throw new Error(`Timeout while sending ${TOKEN}`);
    };
    let caught;
    try {
      verify(fetchFn);
    } catch (err) {
      caught = err;
    }
    expect(caught.code).toBe('UNAVAILABLE');
    expect(caught.message).toContain('Timeout');
    expect(caught.message).not.toContain(TOKEN);
  });

  it.each([undefined, null, ''])('rejects everything when the client id is %j', (clientId) => {
    const body = claims({ aud: clientId });
    expect(() => Auth.verifyIdToken(TOKEN, clientId, respond(200, body), NOW)).toThrow(/CLIENT_ID/);
  });
});

describe('Auth.makeVerifier', () => {
  function setup({ body = claims(), status = 200, clientId = CLIENT_ID, store = new Map(), cache } = {}) {
    const state = { now: NOW, fetches: 0, puts: [], logged: [], store };
    const verifyToken = Auth.makeVerifier({
      clientId,
      logError: (message) => state.logged.push(message),
      fetchFn: () => {
        state.fetches += 1;
        return respond(status, body)();
      },
      nowFn: () => state.now,
      hashFn: (token) => `hash(${token})`,
      cache: cache || {
        get: (key) => (state.store.has(key) ? state.store.get(key) : null),
        put: (key, value, ttl) => {
          state.puts.push({ key, value, ttl });
          state.store.set(key, value);
        },
      },
    });
    return { state, verifyToken };
  }

  it('asks Google once, then answers from the cache', () => {
    const { state, verifyToken } = setup();
    const first = verifyToken(TOKEN);
    expect(verifyToken(TOKEN)).toEqual(first);
    expect(first).toEqual({ email: 'owner@example.com', name: 'Owner' });
    expect(state.fetches).toBe(1);
  });

  it('keys the cache by token hash, never by the token itself', () => {
    const { state, verifyToken } = setup();
    verifyToken(TOKEN);
    expect(state.puts.map((p) => p.key)).toEqual([`idtoken:hash(${CLIENT_ID}:${TOKEN})`]);
  });

  it('keeps separate entries for separate tokens', () => {
    const { state, verifyToken } = setup();
    verifyToken(TOKEN);
    verifyToken(jwt(claims({ jti: 'another' })));
    expect(state.fetches).toBe(2);
  });

  it('caches for 5 minutes', () => {
    const { state, verifyToken } = setup();
    verifyToken(TOKEN);
    expect(state.puts[0].ttl).toBe(300);
  });

  it('never caches past the token expiry', () => {
    const { state, verifyToken } = setup({ body: claims({ exp: String(NOW + 40) }) });
    verifyToken(TOKEN);
    expect(state.puts[0].ttl).toBe(40);
  });

  it('rejects a cached identity once the token has expired', () => {
    const { state, verifyToken } = setup({ body: claims({ exp: String(NOW + 40) }) });
    verifyToken(TOKEN);
    state.now = NOW + 40;
    expect(() => verifyToken(TOKEN)).toThrow(/expired/i);
  });

  it.each([null, 'another-client'])('ignores cached identities once CLIENT_ID is %s', (clientId) => {
    const first = setup();
    first.verifyToken(TOKEN);
    const second = setup({ clientId, store: first.state.store });
    expect(() => second.verifyToken(TOKEN)).toThrow();
  });

  it('still accepts a good token when the cache fails, and logs it', () => {
    const broken = () => {
      throw new Error('cache down');
    };
    const { state, verifyToken } = setup({ cache: { get: broken, put: broken } });
    expect(verifyToken(TOKEN).email).toBe('owner@example.com');
    expect(state.logged).toHaveLength(2);
  });

  it('does not cache a rejection', () => {
    const { state, verifyToken } = setup({ status: 400 });
    expect(() => verifyToken(TOKEN)).toThrow();
    expect(() => verifyToken(TOKEN)).toThrow();
    expect(state.fetches).toBe(2);
    expect(state.puts).toEqual([]);
  });
});
