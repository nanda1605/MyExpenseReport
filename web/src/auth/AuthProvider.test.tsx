import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '../api/client';
import { authFakes, fakeToken, partner1 } from '../test/auth';
import { memoryStore } from '../test/data';
import { AuthProvider, type AuthProviderProps } from './AuthProvider';
import { GoogleButton } from './GoogleButton';
import { createProfileStore } from './profileStore';
import { useAuth } from './useAuth';

function Probe() {
  const { status, user, token, error, signIn, signOut, markExpired } = useAuth();
  return (
    <>
      <p data-testid="state">{`${status}|${user?.email ?? ''}|${token ? 'token' : ''}`}</p>
      {error && <p role="alert">{error}</p>}
      <button onClick={signIn}>retry</button>
      <button onClick={signOut}>out</button>
      <button onClick={markExpired}>expire</button>
    </>
  );
}

function setup(fakes = authFakes()) {
  render(
    <AuthProvider {...fakes.props}>
      <Probe />
    </AuthProvider>,
  );
  return fakes;
}

// What another tab does to the shared store when someone signs in there.
async function signInElsewhere({ props }: ReturnType<typeof authFakes>, user: typeof partner1) {
  await props.store.begin(user.email);
  await props.store.set(user);
}

const state = () => screen.getByTestId('state').textContent;
const becomes = (value: string) => waitFor(() => expect(state()).toBe(value));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('is signed out with no stored profile, and does not redirect', async () => {
  const fakes = setup();
  await becomes('signedOut||');
  expect(fakes.props.startRedirect).not.toHaveBeenCalled();
});

it('takes the token from a redirect return, calls getMe and stores the profile', async () => {
  const token = fakeToken();
  const fakes = setup(authFakes({ overrides: { redirectResult: { idToken: token } } }));
  await becomes(`ready|${partner1.email}|token`);
  expect(fakes.props.getMe).toHaveBeenCalledWith(token);
  expect(fakes.saved()).toEqual(partner1);
  expect(fakes.props.session.current).toBe(token);
});

it('signs in silently on launch when a profile is stored', async () => {
  const fakes = setup(authFakes({ stored: partner1 }));
  await waitFor(() => expect(fakes.props.startRedirect).toHaveBeenCalledWith(partner1.email, expect.objectContaining({ auto: true })));
  expect(state()).toBe(`checking|${partner1.email}|`);
});

it.each([
  ['offline', 'offline'],
  ['skipped', 'expired'],
] as const)('shows the stored profile when the silent sign-in is %s', async (outcome, status) => {
  setup(authFakes({ stored: partner1, overrides: { startRedirect: vi.fn(async () => outcome) } }));
  await becomes(`${status}|${partner1.email}|`);
});

it('does not redirect again after a failed return', async () => {
  const fakes = setup(authFakes({ stored: partner1, overrides: { redirectResult: { error: 'login_required' } } }));
  await becomes(`expired|${partner1.email}|`);
  expect(fakes.props.startRedirect).not.toHaveBeenCalled();
});

it('marks a FORBIDDEN account and forgets its profile', async () => {
  const fakes = authFakes({ overrides: { redirectResult: { idToken: fakeToken() } } });
  fakes.props.getMe.mockRejectedValue(new ApiError('FORBIDDEN', 'no'));
  setup(fakes);
  await waitFor(() => expect(state()).toContain('forbidden'));
  expect(fakes.saved()).toBeUndefined();
});

it('falls back to offline when getMe takes more than 5 s, and recovers when it answers', async () => {
  vi.useFakeTimers();
  let answer!: (user: typeof partner1) => void;
  const fakes = authFakes({ stored: partner1, overrides: { redirectResult: { idToken: fakeToken() } } });
  fakes.props.getMe.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  setup(fakes);
  await act(() => vi.advanceTimersByTimeAsync(4999));
  expect(state()).toContain('checking');
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(state()).toContain('offline');
  await act(async () => answer(partner1));
  expect(state()).toContain('ready');
});

it('expires when the token does', async () => {
  vi.useFakeTimers();
  setup(authFakes({ overrides: { redirectResult: { idToken: fakeToken() } } }));
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(state()).toContain('ready');
  await act(() => vi.advanceTimersByTimeAsync(3600_000));
  expect(state()).toBe(`expired|${partner1.email}|`);
});

it('registers markExpired and markForbidden for the offline queue', async () => {
  const fakes = setup(authFakes({ overrides: { redirectResult: { idToken: fakeToken() } } }));
  await becomes(`ready|${partner1.email}|token`);
  act(() => fakes.props.authErrorRef.current!('UNAUTHENTICATED'));
  expect(state()).toBe(`expired|${partner1.email}|`);
  act(() => fakes.props.authErrorRef.current!('FORBIDDEN'));
  expect(state()).toContain('forbidden');
  expect(fakes.props.clearLocalData).not.toHaveBeenCalled();
});

it('wipes cache, queue and profile when a different account signs in', async () => {
  const other = { ...partner1, email: 'partner@example.com' };
  const fakes = authFakes({ stored: partner1, overrides: { redirectResult: { idToken: fakeToken({ email: other.email }) } } });
  fakes.props.getMe.mockResolvedValue(other);
  setup(fakes);
  await becomes(`ready|${other.email}|token`);
  expect(fakes.props.clearLocalData).toHaveBeenCalledTimes(1);
  expect(fakes.props.store.replace).toHaveBeenCalledWith(partner1.email, other.email);
  expect(fakes.saved()).toEqual(other);
});

it('asks before a different account discards unsynced entries', async () => {
  const fakes = authFakes({ stored: partner1, overrides: { redirectResult: { idToken: fakeToken({ email: 'b@example.com' }) } } });
  fakes.props.pendingCount.mockResolvedValue(2);
  setup(fakes);
  await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  await becomes(`expired|${partner1.email}|`);
  expect(fakes.props.clearLocalData).not.toHaveBeenCalled();
  expect(fakes.props.getMe).not.toHaveBeenCalled();
});

it('signs out and clears everything when nothing is waiting to sync', async () => {
  const fakes = setup(authFakes({ overrides: { redirectResult: { idToken: fakeToken() } } }));
  await becomes(`ready|${partner1.email}|token`);
  await userEvent.click(screen.getByRole('button', { name: 'out' }));
  await becomes('signedOut||');
  expect(fakes.props.clearLocalData).toHaveBeenCalled();
  expect(fakes.props.google.disableAutoSelect).toHaveBeenCalled();
  expect(fakes.saved()).toBeUndefined();
  expect(fakes.props.session.current).toBeNull();
});

it.each([
  ['Cancel', false],
  ['Sign out and discard', true],
])('warns about unsynced entries: %s', async (button, cleared) => {
  const fakes = authFakes({ overrides: { redirectResult: { idToken: fakeToken() } } });
  fakes.props.pendingCount.mockResolvedValue(3);
  setup(fakes);
  await becomes(`ready|${partner1.email}|token`);
  await userEvent.click(screen.getByRole('button', { name: 'out' }));
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('3 unsynced entries will be lost');
  await userEvent.click(screen.getByRole('button', { name: button }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(fakes.props.clearLocalData).toHaveBeenCalledTimes(cleared ? 1 : 0);
  expect(state()).toContain(cleared ? 'signedOut' : 'ready');
});

it('records the sign-out before clearing the local data', async () => {
  const fakes = authFakes({ overrides: { redirectResult: { idToken: fakeToken() } } });
  let currentWhileClearing: boolean | undefined;
  fakes.props.clearLocalData.mockImplementation(async () => {
    currentWhileClearing = await fakes.props.store.isLatest(partner1.email);
  });
  setup(fakes);
  await becomes(`ready|${partner1.email}|token`);
  await userEvent.click(screen.getByRole('button', { name: 'out' }));
  await becomes('signedOut||');
  expect(currentWhileClearing).toBe(false);
});

it('signIn() redirects with the stored email', async () => {
  const fakes = setup(authFakes({ overrides: { redirectResult: { idToken: fakeToken() } } }));
  await becomes(`ready|${partner1.email}|token`);
  await userEvent.click(screen.getByRole('button', { name: 'expire' }));
  await userEvent.click(screen.getByRole('button', { name: 'retry' }));
  await waitFor(() =>
    expect(fakes.props.startRedirect).toHaveBeenCalledWith(partner1.email, expect.objectContaining({ auto: false })),
  );
});

it("signing out leaves a profile that another tab has replaced", async () => {
  const fakes = setup(authFakes({ overrides: { redirectResult: { idToken: fakeToken() } } }));
  await becomes(`ready|${partner1.email}|token`);
  await signInElsewhere(fakes, { ...partner1, email: 'partner@example.com' });
  await userEvent.click(screen.getByRole('button', { name: 'out' }));
  await becomes('signedOut||');
  expect(fakes.saved()?.email).toBe('partner@example.com');
});

it('keeps a profile that another tab saves while this one is signing out', async () => {
  const partner = { ...partner1, email: 'partner@example.com' };
  const fakes = setup(authFakes({ overrides: { redirectResult: { idToken: fakeToken() } } }));
  await becomes(`ready|${partner1.email}|token`);

  // The other tab saves its profile just after this one has next read the stored one.
  const read = fakes.props.store.get;
  let switching = true;
  const takeOver = async () => {
    if (!switching) return;
    switching = false;
    await signInElsewhere(fakes, partner);
  };
  fakes.props.store.get = vi.fn(async () => {
    const value = await read();
    await takeOver();
    return value;
  });

  await userEvent.click(screen.getByRole('button', { name: 'out' }));
  await becomes('signedOut||');
  // With no separate read to interrupt, the switch happens here.
  await takeOver();
  expect(fakes.saved()).toEqual(partner);
});

it("keeps another account's profile when this one is FORBIDDEN", async () => {
  const partner = { ...partner1, email: 'partner@example.com' };
  const fakes = authFakes({ stored: partner1, overrides: { redirectResult: { idToken: fakeToken() } } });
  fakes.props.getMe.mockImplementation(async () => {
    await signInElsewhere(fakes, partner);
    throw new ApiError('FORBIDDEN', 'no');
  });
  setup(fakes);
  await waitFor(() => expect(state()).toContain('forbidden'));
  expect(fakes.saved()).toEqual(partner);
});

describe('when another tab signs in as someone else', () => {
  const partner = { ...partner1, email: 'partner@example.com' };

  function slowSignIn(stored?: typeof partner1) {
    let answer!: (user: typeof partner1) => void;
    const fakes = authFakes({ stored, overrides: { redirectResult: { idToken: fakeToken() } } });
    fakes.props.getMe.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    setup(fakes);
    return { fakes, answer: () => act(async () => answer(partner1)) };
  }

  it('ignores a late answer on a first sign-in', async () => {
    const { fakes, answer } = slowSignIn();
    await waitFor(() => expect(fakes.props.getMe).toHaveBeenCalled());
    await signInElsewhere(fakes, partner);
    await answer();
    await becomes('signedOut||');
    expect(fakes.saved()).toEqual(partner);
    expect(fakes.props.session.current).toBeNull();
  });

  it('ignores a late answer before the other tab has saved its profile', async () => {
    const { fakes, answer } = slowSignIn(partner1);
    await waitFor(() => expect(fakes.props.getMe).toHaveBeenCalled());
    await fakes.props.store.delIf(() => true);
    await fakes.props.store.begin(partner.email);
    await answer();
    await becomes(`expired|${partner1.email}|`);
    expect(fakes.saved()).toBeUndefined();
  });

  it.each([
    ['a third account', { ...partner1, email: 'third@example.com' }],
    ['the previous account again', partner1],
  ])('keeps the profile of %s, saved while this tab was clearing', async (_name, newer) => {
    const fakes = authFakes({ stored: partner1, overrides: { redirectResult: { idToken: fakeToken({ email: partner.email }) } } });
    let cleared!: () => void;
    fakes.props.clearLocalData.mockReturnValue(new Promise((resolve) => (cleared = resolve)));
    setup(fakes);
    await waitFor(() => expect(fakes.props.clearLocalData).toHaveBeenCalled());
    await signInElsewhere(fakes, newer);
    await act(async () => cleared());
    await becomes('signedOut||');
    expect(fakes.saved()).toEqual(newer);
    expect(fakes.props.getMe).not.toHaveBeenCalled();
  });

  it('stops a switch when a third account signed in while the question was open', async () => {
    const third = { ...partner1, email: 'third@example.com' };
    const fakes = authFakes({ stored: partner1, overrides: { redirectResult: { idToken: fakeToken({ email: partner.email }) } } });
    fakes.props.pendingCount.mockResolvedValue(1);
    setup(fakes);
    await screen.findByRole('alertdialog');
    await signInElsewhere(fakes, third);
    await userEvent.click(screen.getByRole('button', { name: 'Switch account and discard' }));
    await waitFor(() => expect(state()).not.toContain('token'));
    expect(fakes.saved()).toEqual(third);
    expect(await fakes.props.store.isLatest(third.email)).toBe(true);
    expect(fakes.props.clearLocalData).not.toHaveBeenCalled();
    expect(fakes.props.getMe).not.toHaveBeenCalled();
  });

  it.each([
    ['another account', { ...partner1, email: 'third@example.com' }],
    ['the previous account again', partner1],
  ])('leaves a newer sign-in by %s, still waiting for getMe, when an older question is confirmed', async (_name, newer) => {
    const store = createProfileStore(memoryStore());
    await store.begin(partner1.email);
    await store.set(partner1);
    const tab = (email: string) => {
      const fakes = authFakes({ overrides: { store, redirectResult: { idToken: fakeToken({ email }) } } });
      fakes.props.pendingCount.mockResolvedValue(1);
      return fakes;
    };

    const older = tab(partner.email);
    setup(older);
    await screen.findByRole('alertdialog');
    // The other tab: it drops the previous profile if switching, then waits for the server.
    let answer!: (user: typeof partner1) => void;
    const other = tab(newer.email);
    other.props.getMe.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const elsewhere = render(
      <AuthProvider {...other.props}>
        <p />
      </AuthProvider>,
    );
    if (newer.email !== partner1.email) {
      await userEvent.click((await within(elsewhere.container).findAllByRole('button', { name: 'Switch account and discard' }))[0]);
    }
    await waitFor(() => expect(other.props.getMe).toHaveBeenCalled());

    await userEvent.click(screen.getAllByRole('button', { name: 'Switch account and discard' })[0]);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(older.props.getMe).not.toHaveBeenCalled();
    expect(older.props.clearLocalData).not.toHaveBeenCalled();
    expect(await store.isLatest(newer.email)).toBe(true);
    await act(async () => answer(newer));
    await waitFor(async () => expect(await store.get()).toEqual(newer));
  });

  it("never falls back to another account's profile when getMe fails late", async () => {
    let fail!: (error: Error) => void;
    const fakes = authFakes({ overrides: { redirectResult: { idToken: fakeToken() } } });
    fakes.props.getMe.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
    // The other tab saves its profile just before this sign-in is recorded as the newest.
    const record = fakes.props.store.begin.getMockImplementation()!;
    fakes.props.store.begin.mockImplementationOnce(async (email) => {
      await record(partner.email);
      await fakes.props.store.set(partner);
      return record(email);
    });
    setup(fakes);
    await waitFor(() => expect(fakes.props.getMe).toHaveBeenCalled());
    expect(state()).toBe('checking||token');
    await act(async () => fail(new ApiError('NETWORK', 'down')));
    await becomes('signedOut||token');
  });

  it('does not check a superseded token again on reconnect', async () => {
    const fakes = authFakes({ stored: partner1, overrides: { redirectResult: { idToken: fakeToken() } } });
    fakes.props.getMe.mockRejectedValue(new ApiError('NETWORK', 'down'));
    setup(fakes);
    await becomes(`offline|${partner1.email}|token`);
    await signInElsewhere(fakes, partner);
    act(() => void window.dispatchEvent(new Event('online')));
    await becomes(`expired|${partner1.email}|`);
    expect(fakes.props.getMe).toHaveBeenCalledTimes(1);
  });
});

describe('a sign-out in another tab', () => {
  async function signedInStore() {
    const store = createProfileStore(memoryStore());
    await store.begin(partner1.email);
    await store.set(partner1);
    return store;
  }
  const signOutElsewhere = (store: ReturnType<typeof createProfileStore>) => store.delIf(() => true);

  it.each(['latest', 'get'] as const)('survives a reauthentication paused after %s()', async (method) => {
    const store = await signedInStore();
    let resume!: () => void;
    const paused = new Promise<void>((resolve) => (resume = resolve));
    const read = vi.fn(async () => {
      const value = await store[method]();
      await paused;
      return value;
    });
    const fakes = authFakes({
      overrides: { store: { ...store, [method]: read }, redirectResult: { idToken: fakeToken() } },
    });
    setup(fakes);
    await waitFor(() => expect(read).toHaveBeenCalled());
    await signOutElsewhere(store);
    await act(async () => resume());
    await becomes('signedOut||');
    expect(await store.isLatest(partner1.email)).toBe(false);
    expect(fakes.props.getMe).not.toHaveBeenCalled();
    expect(fakes.props.session.current).toBeNull();
  });

  it.each([
    ['a sign-out', signOutElsewhere],
    ['a sign-in as someone else', (store: ReturnType<typeof createProfileStore>) => store.begin('partner@example.com')],
  ])('or %s, during a redirect, survives the return', async (_name, meanwhile) => {
    const store = await signedInStore();
    const leaving = authFakes({ overrides: { store } });
    const first = render(
      <AuthProvider {...leaving.props}>
        <p />
      </AuthProvider>,
    );
    await waitFor(() => expect(leaving.props.startRedirect).toHaveBeenCalled());
    const [, options] = leaving.props.startRedirect.mock.calls[0] as unknown as Parameters<AuthProviderProps['startRedirect']>;
    first.unmount();
    await meanwhile(store);
    const before = await store.latest();

    const back = authFakes({ overrides: { store, redirectResult: { idToken: fakeToken(), since: options.since } } });
    setup(back);
    await waitFor(() => expect(state()).toContain('signedOut'));
    expect(await store.latest()).toEqual(before);
    expect(back.props.getMe).not.toHaveBeenCalled();
  });

  // An expired tab showing the Google button, as the app's expired screen does.
  async function expiredTab() {
    const store = await signedInStore();
    const fakes = authFakes({ overrides: { store, redirectResult: { idToken: fakeToken() } } });
    render(
      <AuthProvider {...fakes.props}>
        <Probe />
        <GoogleButton />
      </AuthProvider>,
    );
    await becomes(`ready|${partner1.email}|token`);
    await userEvent.click(screen.getByRole('button', { name: 'expire' }));
    fakes.props.getMe.mockClear();
    return { store, fakes };
  }

  it('is not undone by a Google popup that was already open', async () => {
    const { store, fakes } = await expiredTab();
    await act(async () => fakes.open());
    await signOutElsewhere(store);
    const signedOut = await store.latest();
    await act(async () => fakes.credential(fakeToken()));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(await store.latest()).toEqual(signedOut);
    expect(fakes.props.getMe).not.toHaveBeenCalled();
    expect(fakes.props.session.current).toBeNull();
  });

  it('gives way to a Google popup opened after it', async () => {
    const { store, fakes } = await expiredTab();
    await signOutElsewhere(store);
    await act(async () => fakes.tap(fakeToken()));
    await becomes(`ready|${partner1.email}|token`);
    expect(await store.isLatest(partner1.email)).toBe(true);
  });

  it('is not undone by a credential with no click seen', async () => {
    const { store, fakes } = await expiredTab();
    await signOutElsewhere(store);
    const signedOut = await store.latest();
    await act(async () => fakes.credential(fakeToken()));
    expect(await store.latest()).toEqual(signedOut);
    expect(fakes.props.getMe).not.toHaveBeenCalled();
  });

  it('is not undone by a popup that returns after the button has been drawn again', async () => {
    const { store, fakes } = await expiredTab();
    await act(async () => fakes.open());
    await signOutElsewhere(store);
    const signedOut = await store.latest();
    // Coming back online draws the button again, which replaces Google's callback.
    await act(async () => void window.dispatchEvent(new Event('online')));
    await act(async () => fakes.credential(fakeToken()));
    expect(await store.latest()).toEqual(signedOut);
    expect(fakes.props.getMe).not.toHaveBeenCalled();
  });

  it('is not undone by tapping sign in on an expired tab', async () => {
    const store = await signedInStore();
    const fakes = authFakes({ overrides: { store, redirectResult: { idToken: fakeToken() } } });
    setup(fakes);
    await becomes(`ready|${partner1.email}|token`);
    await userEvent.click(screen.getByRole('button', { name: 'expire' }));
    await signOutElsewhere(store);
    await userEvent.click(screen.getByRole('button', { name: 'retry' }));
    expect(fakes.props.startRedirect).not.toHaveBeenCalled();
  });
});
