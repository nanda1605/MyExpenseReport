import { type MutableRefObject, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import type { GoogleIdentity } from './google';
import { decodeClaims } from './jwt';
import type { ProfileStore, Since } from './profileStore';
import type { RedirectResult, RedirectStart } from './redirect';
import { AuthContext, type AuthStatus, GoogleButtonContext, type User } from './useAuth';

export interface AuthProviderProps {
  google: GoogleIdentity;
  startRedirect(loginHint: string | undefined, options: { auto: boolean; since?: Since }): Promise<RedirectStart>;
  redirectResult: RedirectResult | null;
  getMe(token: string): Promise<User>;
  store: ProfileStore;
  // The API client reads the token from here. It is kept in memory only.
  session: { current: string | null };
  clearLocalData(): Promise<void>;
  pendingCount(): Promise<number>;
  authErrorRef: MutableRefObject<((code: 'UNAUTHENTICATED' | 'FORBIDDEN') => void) | null>;
}

const GET_ME_TIMEOUT_MS = 5000;

interface State {
  status: AuthStatus;
  user: User | null;
  token: string | null;
  error: string | null;
}

interface Question {
  count: number;
  confirmLabel: string;
  answer(discard: boolean): void;
}

const sameEmail = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function AuthProvider({ children, ...props }: AuthProviderProps & { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'checking', user: null, token: null, error: null });
  const [question, setQuestion] = useState<Question | null>(null);
  const latest = useRef({ props, state });
  useLayoutEffect(() => {
    latest.current = { props, state };
  });
  // Bumped whenever the sign-in changes, so a slow earlier answer is ignored.
  const generation = useRef(0);
  const expiry = useRef<{ at: number; timer?: ReturnType<typeof setTimeout> }>({ at: 0 });
  const started = useRef(false);
  // What was recorded as the Google popup opened.
  const popup = useRef<Promise<Since | undefined>>();

  const update = useCallback((change: Partial<State>) => setState((s) => ({ ...s, ...change })), []);

  const dropToken = useCallback(() => {
    generation.current += 1;
    latest.current.props.session.current = null;
    clearTimeout(expiry.current.timer);
    expiry.current = { at: 0 };
  }, []);

  // Another tab has signed in since. Carrying on would act against the newer account.
  const supersede = useCallback(() => {
    dropToken();
    setState((s) => ({
      status: s.user ? 'expired' : 'signedOut',
      user: s.user,
      token: null,
      error: 'The sign-in changed in another tab.',
    }));
  }, [dropToken]);

  const storedUser = useCallback(async () => {
    try {
      return await latest.current.props.store.get();
    } catch {
      return undefined;
    }
  }, []);

  // What is recorded now, to tell a sign-in or sign-out made after this from an older one.
  const readSince = useCallback(
    () =>
      latest.current.props.store
        .latest()
        .then((record) => ({ record }))
        .catch(() => undefined),
    [],
  );

  const markExpired = useCallback(() => {
    if (!latest.current.state.user) return;
    dropToken();
    update({ status: 'expired', token: null });
  }, [dropToken, update]);

  const markForbidden = useCallback(() => update({ status: 'forbidden' }), [update]);

  const ask = useCallback(
    (count: number, confirmLabel: string) =>
      new Promise<boolean>((resolve) =>
        setQuestion({
          count,
          confirmLabel,
          answer: (discard) => {
            setQuestion(null);
            resolve(discard);
          },
        }),
      ),
    [],
  );

  const verify = useCallback(
    async (token: string) => {
      const mine = ++generation.current;
      const { getMe, store } = latest.current.props;
      const email = decodeClaims(token)?.email ?? '';
      // A profile of any other account is never shown with this token.
      const stored = await storedUser();
      const known = stored && sameEmail(stored.email, email) ? stored : undefined;
      // Without storage there is nothing shared to protect, so the sign-in goes ahead.
      const current = await store.isLatest(email).catch(() => true);
      if (mine !== generation.current) return;
      if (!current) return supersede();
      update({ status: 'checking', token, user: known ?? null, error: null });
      // A stored profile is shown rather than waiting for a slow server.
      const fallback = setTimeout(() => {
        if (mine === generation.current && known) update({ status: 'offline' });
      }, GET_ME_TIMEOUT_MS);

      try {
        const user = await getMe(token);
        if (mine !== generation.current) return;
        const saved = await store.set(user).catch(() => true);
        if (mine !== generation.current) return;
        if (!saved) return supersede();
        update({ status: 'ready', user });
      } catch (err) {
        if (mine !== generation.current) return;
        const code = err instanceof ApiError ? err.code : 'INTERNAL';
        if (code === 'FORBIDDEN') {
          // A removed account must not open the app offline later. Another tab's profile stays.
          await store.delIf((saved) => sameEmail(saved.email, email)).catch(() => {});
          update({ status: 'forbidden', user: null });
        } else if (code === 'UNAUTHENTICATED') {
          dropToken();
          update({ status: known ? 'expired' : 'signedOut', token: null, error: known ? null : 'Sign-in was not accepted.' });
        } else {
          update({
            status: known ? 'offline' : 'signedOut',
            error: known ? null : 'Could not reach the server. Try signing in again.',
          });
        }
      } finally {
        clearTimeout(fallback);
      }
    },
    [dropToken, storedUser, supersede, update],
  );

  // A new token, from the Google button or a redirect. Both pass what was recorded before Google was
  // asked, so that a sign-out or sign-in while the popup was open or the page away counts as newer.
  const accept = useCallback(
    async (token: string, left?: Since) => {
      const { clearLocalData, pendingCount, session, store } = latest.current.props;
      const claims = decodeClaims(token);
      // Read before the profile, so a sign-in or sign-out from here on counts as newer.
      const since = left ?? (await readSince());
      const known = await storedUser();
      if (!claims?.email || !claims.exp) {
        update({ status: known ? 'expired' : 'signedOut', user: known ?? null, error: 'Sign-in failed.' });
        return;
      }
      // Shared device: nothing of the previous account may reach the next one.
      const switching = !!known && !sameEmail(known.email, claims.email);
      if (known && switching) {
        const count = await pendingCount();
        if (count > 0 && !(await ask(count, 'Switch account and discard'))) {
          update({ status: 'expired', user: known, token: null });
          return;
        }
      }
      // From here on, a slower sign-in as anyone else in another tab is ignored.
      // Never override a newer sign-out, or another account's newer sign-in, even one still
      // waiting for its profile.
      const recorded = await store.begin(claims.email, since).catch(() => true);
      if (!recorded) return supersede();
      if (known && switching) {
        dropToken();
        update({ status: 'checking', user: null, token: null });
        try {
          await clearLocalData();
          // Another tab may have signed in while this one was clearing.
          if (!(await store.replace(known.email, claims.email))) return supersede();
        } catch {
          update({ status: 'signedOut', error: 'Could not clear the previous account. Reload and try again.' });
          return;
        }
      }

      session.current = token;
      clearTimeout(expiry.current.timer);
      const at = claims.exp * 1000;
      expiry.current = { at, timer: setTimeout(markExpired, at - Date.now()) };
      await verify(token);
    },
    [ask, dropToken, markExpired, readSince, storedUser, supersede, update, verify],
  );

  const redirect = useCallback(
    async (user: User, auto: boolean) => {
      const { startRedirect } = latest.current.props;
      const current = await readSince();
      // Already signed out or switched elsewhere: a silent sign-in must not bring this one back.
      if (current?.record && !sameEmail(current.record.email, user.email)) return supersede();
      const outcome = await startRedirect(user.email, { auto, since: current });
      if (outcome === 'offline') update({ status: 'offline' });
      if (outcome === 'skipped') update({ status: 'expired' });
    },
    [readSince, supersede, update],
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const result = latest.current.props.redirectResult;
    void (async () => {
      if (result && 'idToken' in result) return accept(result.idToken, result.since);
      const known = await storedUser();
      if (!known) return update({ status: 'signedOut' });
      // Google has just said no, so asking again would loop.
      if (result) return update({ status: 'expired', user: known });
      update({ status: 'checking', user: known });
      await redirect(known, true);
    })();
  }, [accept, redirect, storedUser, update]);

  const { authErrorRef } = props;
  useEffect(() => {
    authErrorRef.current = (code) => (code === 'FORBIDDEN' ? markForbidden() : markExpired());
    return () => {
      authErrorRef.current = null;
    };
  }, [authErrorRef, markExpired, markForbidden]);

  useEffect(() => {
    // iOS suspends timers in the background, so expiry is checked again on return.
    const checkExpiry = () => {
      if (expiry.current.at && expiry.current.at <= Date.now()) markExpired();
    };
    const reconnect = () => {
      const { status, token, user } = latest.current.state;
      if (status !== 'offline' || !user) return;
      // No automatic redirect here: reloading the page would lose what is being typed.
      if (token) void verify(token);
      else update({ status: 'expired' });
    };
    document.addEventListener('visibilitychange', checkExpiry);
    window.addEventListener('online', reconnect);
    return () => {
      document.removeEventListener('visibilitychange', checkExpiry);
      window.removeEventListener('online', reconnect);
    };
  }, [markExpired, update, verify]);

  const signIn = useCallback(() => {
    const { user, token, status } = latest.current.state;
    if (status === 'offline' && token) void verify(token);
    else if (user) void redirect(user, false);
  }, [redirect, verify]);

  const signOut = useCallback(() => {
    void (async () => {
      const { clearLocalData, pendingCount, google, store } = latest.current.props;
      const count = await pendingCount();
      if (count > 0 && !(await ask(count, 'Sign out and discard'))) return;
      const { user } = latest.current.state;
      dropToken();
      // Recorded first, so other tabs stop sending while the data is cleared.
      // Another tab may have signed in as someone else: their profile stays.
      if (user) await store.delIf((saved) => sameEmail(saved.email, user.email));
      await clearLocalData();
      google.disableAutoSelect();
      update({ status: 'signedOut', user: null, token: null, error: null });
    })().catch(() => update({ error: 'Could not sign out. Try again.' }));
  }, [ask, dropToken, update]);

  const renderGoogleButton = useCallback(
    (element: HTMLElement) => {
      // Stands in if Google never reports the click. Not renewed when the button is drawn again,
      // which can happen with a popup open.
      popup.current ??= readSince();
      return latest.current.props.google.renderButton(
        element,
        (token) => void popup.current!.then((since) => accept(token, since)),
        () => {
          popup.current = readSince();
        },
      );
    },
    [accept, readSince],
  );

  const auth = useMemo(
    () => ({ ...state, signIn, signOut, markExpired, markForbidden }),
    [state, signIn, signOut, markExpired, markForbidden],
  );

  return (
    <AuthContext.Provider value={auth}>
      <GoogleButtonContext.Provider value={renderGoogleButton}>
        {children}
        {question && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/50 p-4">
            <div role="alertdialog" aria-modal="true" aria-labelledby="discard-text" className="max-w-sm rounded-lg bg-surface p-4">
              <p id="discard-text">
                {question.count} unsynced {question.count === 1 ? 'entry' : 'entries'} will be lost. Cancel and sync first to keep
                {question.count === 1 ? ' it' : ' them'}.
              </p>
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <button type="button" autoFocus className="min-h-11 rounded px-4" onClick={() => question.answer(false)}>
                  Cancel
                </button>
                <button type="button" className="min-h-11 rounded px-4 text-expense" onClick={() => question.answer(true)}>
                  {question.confirmLabel}
                </button>
              </div>
            </div>
          </div>
        )}
      </GoogleButtonContext.Provider>
    </AuthContext.Provider>
  );
}
