import { startRedirect, takeRedirectReturn } from './redirect';

const clientId = 'client.apps.googleusercontent.com';

function fakeWindow(hash = '') {
  const location = { origin: 'http://localhost:5173', pathname: '/', search: '', hash, assign: vi.fn() };
  const history = { replaceState: vi.fn() };
  return { location, history, localStorage, navigator: { onLine: true }, fetch: vi.fn(async () => new Response()) };
}

const token = (claims: object) => `x.${btoa(JSON.stringify(claims))}.y`;
const good = (nonce: string) => ({ aud: clientId, nonce, exp: Date.now() / 1000 + 3600, email: 'a@example.com' });

async function started(hash = '#/calendar') {
  const win = fakeWindow(hash);
  await startRedirect(win, clientId, 'a@example.com', { auto: true });
  const url = new URL(win.location.assign.mock.calls[0][0]);
  return { win, url, state: url.searchParams.get('state')!, nonce: url.searchParams.get('nonce')! };
}

beforeEach(() => localStorage.clear());

it('goes to Google silently with the login hint', async () => {
  const { url } = await started();
  expect(url.origin).toBe('https://accounts.google.com');
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    client_id: clientId,
    redirect_uri: 'http://localhost:5173/',
    response_type: 'id_token',
    prompt: 'none',
    login_hint: 'a@example.com',
  });
});

it('returns the token and restores the route', async () => {
  const { state, nonce } = await started();
  const jwt = token(good(nonce));
  const win = fakeWindow(`#state=${state}&id_token=${jwt}`);
  expect(takeRedirectReturn(win, clientId)).toEqual({ idToken: jwt });
  expect(win.history.replaceState).toHaveBeenCalledWith(null, '', '/#/calendar');
});

it('reports the error Google returns', async () => {
  const { state } = await started();
  expect(takeRedirectReturn(fakeWindow(`#error=login_required&state=${state}`), clientId)).toEqual({
    error: 'login_required',
  });
});

it.each([
  ['a wrong state', 'other', {}],
  ['a wrong nonce', undefined, { nonce: 'other' }],
  ['another audience', undefined, { aud: 'other' }],
  ['an expired token', undefined, { exp: 1 }],
])('rejects %s', async (_name, wrongState, claims) => {
  const { state, nonce } = await started();
  const jwt = token({ ...good(nonce), ...claims });
  const result = takeRedirectReturn(fakeWindow(`#state=${wrongState ?? state}&id_token=${jwt}`), clientId);
  expect(result).toHaveProperty('error');
});

it('rejects a token nobody asked for, and removes it from the address', () => {
  const win = fakeWindow(`#id_token=${token(good('n'))}&state=s`);
  expect(takeRedirectReturn(win, clientId)).toHaveProperty('error');
  expect(win.history.replaceState).toHaveBeenCalledWith(null, '', '/');
});

it('leaves app routes alone', () => {
  const win = fakeWindow('#/report?error=1');
  expect(takeRedirectReturn(win, clientId)).toBeNull();
  expect(win.history.replaceState).not.toHaveBeenCalled();
});

it('does not redirect while offline or when Google is unreachable', async () => {
  const offline = fakeWindow();
  offline.navigator.onLine = false;
  expect(await startRedirect(offline, clientId, undefined, { auto: true })).toBe('offline');
  const unreachable = fakeWindow();
  unreachable.fetch.mockRejectedValue(new TypeError('failed'));
  expect(await startRedirect(unreachable, clientId, undefined, { auto: true })).toBe('offline');
  expect(unreachable.location.assign).not.toHaveBeenCalled();
});

it('does not repeat an automatic redirect that never came back, but a tap still works', async () => {
  await started();
  const again = fakeWindow();
  expect(await startRedirect(again, clientId, undefined, { auto: true })).toBe('skipped');
  expect(await startRedirect(again, clientId, undefined, { auto: false })).toBe('started');
});

it('carries what it was given across the page load, including "no record"', async () => {
  for (const since of [{ record: { id: '7' } }, { record: undefined }]) {
    const win = fakeWindow();
    await startRedirect(win, clientId, undefined, { auto: false, since });
    const params = new URL(win.location.assign.mock.calls[0][0]).searchParams;
    const jwt = token(good(params.get('nonce')!));
    const back = takeRedirectReturn(fakeWindow(`#state=${params.get('state')}&id_token=${jwt}`), clientId);
    expect(back).toHaveProperty('since');
    expect((back as { since: unknown }).since).toEqual(since);
  }
});
