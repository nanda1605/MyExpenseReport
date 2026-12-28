// Silent sign-in by full-page redirect (docs/decisions/sign-in-spike.md, method C). The token comes
// back in the URL fragment, which HashRouter also uses, so takeRedirectReturn runs before rendering.
import { decodeClaims } from './jwt';
import type { Since } from './profileStore';

export type RedirectStart = 'started' | 'offline' | 'skipped';
// `since` is what startRedirect was given, carried across the page load.
export type RedirectResult = { idToken: string; since?: Since } | { error: string };

export interface RedirectWindow {
  location: { origin: string; pathname: string; search: string; hash: string; assign(url: string): void };
  history: { replaceState(data: unknown, unused: string, url: string): void };
  localStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  navigator: { onLine: boolean };
  fetch: typeof fetch;
}

const PENDING = 'auth.pending';
const RETRY_AFTER_MS = 60_000;
const PROBE_TIMEOUT_MS = 3000;

interface Pending {
  state: string;
  nonce: string;
  route: string;
  at: number;
  since?: Since;
}

const randomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

function readPending(win: RedirectWindow): Pending | null {
  try {
    return JSON.parse(win.localStorage.getItem(PENDING) ?? 'null') as Pending | null;
  } catch {
    return null;
  }
}

// navigator.onLine is true on a network without internet, where leaving the app would strand the
// user on the browser's error page.
async function canReachGoogle(win: RedirectWindow): Promise<boolean> {
  if (!win.navigator.onLine) return false;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), PROBE_TIMEOUT_MS);
  try {
    await win.fetch('https://accounts.google.com/gsi/client', { mode: 'no-cors', cache: 'no-store', signal: abort.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// auto: started by the app, not by a tap. It is skipped if a recent redirect never came back
// (Google showed an error page), so reopening the app cannot loop.
export async function startRedirect(
  win: RedirectWindow,
  clientId: string,
  loginHint: string | undefined,
  { auto, since }: { auto: boolean; since?: Since },
): Promise<RedirectStart> {
  const previous = readPending(win);
  if (auto && previous && Date.now() - previous.at < RETRY_AFTER_MS) return 'skipped';
  if (!(await canReachGoogle(win))) return 'offline';

  const pending: Pending = { state: randomId(), nonce: randomId(), route: win.location.hash, at: Date.now(), since };
  win.localStorage.setItem(PENDING, JSON.stringify(pending));
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: win.location.origin + win.location.pathname,
    response_type: 'id_token',
    scope: 'openid email profile',
    state: pending.state,
    nonce: pending.nonce,
    prompt: 'none',
  });
  if (loginHint) params.set('login_hint', loginHint);
  win.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  return 'started';
}

// null when this page load is not a return from Google.
export function takeRedirectReturn(win: RedirectWindow, clientId: string): RedirectResult | null {
  const fragment = win.location.hash.slice(1);
  if (fragment.startsWith('/')) return null;
  const params = new URLSearchParams(fragment);
  const idToken = params.get('id_token');
  const error = params.get('error');
  if (!idToken && !error) return null;

  const pending = readPending(win);
  win.localStorage.removeItem(PENDING);
  // Takes the token out of the address bar and history, and puts the app's route back.
  win.history.replaceState(null, '', win.location.pathname + win.location.search + (pending?.route ?? ''));

  // Without a matching state, someone else made this link.
  if (!pending || params.get('state') !== pending.state) return { error: 'state_mismatch' };
  if (!idToken) return { error: error! };
  const claims = decodeClaims(idToken);
  if (!claims || claims.nonce !== pending.nonce || claims.aud !== clientId || !(Number(claims.exp) * 1000 > Date.now())) {
    return { error: 'invalid_token' };
  }
  return { idToken, since: pending.since };
}
