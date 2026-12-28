import { vi } from 'vitest';
import type { AuthProviderProps } from '../auth/AuthProvider';
import type { User } from '../auth/useAuth';

export const partner1: User = { email: 'partner1@example.com', displayName: 'Partner 1', role: 'owner', color: '#0f766e' };

export function fakeToken(claims: Record<string, unknown> = {}) {
  const payload = { email: partner1.email, exp: Math.floor(Date.now() / 1000) + 3600, ...claims };
  return `x.${btoa(JSON.stringify(payload)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.y`;
}

// Fakes for everything AuthProvider touches. For the Google button, `open()` is the click that opens
// the popup, and `tap(token)` is a click followed by the popup returning. `credential` is only the return.
export function authFakes(options: { stored?: User; overrides?: Partial<AuthProviderProps> } = {}) {
  let saved = options.stored;
  let signIn: string | undefined = options.stored?.email;
  let id = 0;
  const isLatest = (email: string) => signIn?.toLowerCase() === email.toLowerCase();
  let onCredential: ((token: string) => void) | undefined;
  let onClick: (() => void) | undefined;
  const defaults = {
    google: {
      renderButton: vi.fn(async (element: HTMLElement, callback: (token: string) => void, clicked: () => void) => {
        onCredential = callback;
        onClick = clicked;
        const button = document.createElement('button');
        button.textContent = 'Sign in with Google';
        element.replaceChildren(button);
      }),
      disableAutoSelect: vi.fn(),
    },
    startRedirect: vi.fn(async () => 'started' as const),
    getMe: vi.fn(async (_token: string) => partner1),
    store: {
      get: vi.fn(async () => saved),
      latest: vi.fn(async () => (signIn === undefined ? undefined : { email: signIn, id: String(id) })),
      begin: vi.fn(async (email: string, since?: { record: { id: string } | undefined }) => {
        const unchanged = !since || since.record?.id === (signIn === undefined ? undefined : String(id));
        if (!unchanged && !isLatest(email)) return false;
        signIn = email;
        id += 1;
        return true;
      }),
      isLatest: vi.fn(async (email: string) => isLatest(email)),
      set: vi.fn(async (user: User) => {
        if (!isLatest(user.email)) return false;
        saved = user;
        return true;
      }),
      replace: vi.fn(async (previous: string, by: string) => {
        if (!isLatest(by)) return false;
        if (saved?.email === previous) saved = undefined;
        return true;
      }),
      delIf: vi.fn(async (matches: (account: { email: string }) => boolean) => {
        if (signIn && matches({ email: signIn })) {
          signIn = '';
          id += 1;
        }
        if (saved && matches(saved)) saved = undefined;
      }),
    },
    session: { current: null as string | null },
    clearLocalData: vi.fn(async () => {}),
    pendingCount: vi.fn(async () => 0),
    authErrorRef: { current: null } as AuthProviderProps['authErrorRef'],
    redirectResult: null,
  } satisfies AuthProviderProps;
  // Overrides are stand-ins for the same mocks, so the mock methods stay typed.
  const props = { ...defaults, ...options.overrides } as typeof defaults;
  const open = () => onClick!();
  const credential = (token: string) => onCredential!(token);
  const tap = (token: string) => {
    open();
    credential(token);
  };
  return { props, open, credential, tap, saved: () => saved };
}
