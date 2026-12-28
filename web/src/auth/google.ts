// The Google Identity Services button (docs/decisions/sign-in-spike.md, method A).
export interface GoogleIdentity {
  // onClick runs as the button is clicked to open the popup, onCredential when the popup returns.
  renderButton(element: HTMLElement, onCredential: (idToken: string) => void, onClick: () => void): Promise<void>;
  disableAutoSelect(): void;
}

interface GsiId {
  initialize(config: object): void;
  renderButton(element: HTMLElement, options: object): void;
  disableAutoSelect(): void;
}

declare global {
  interface Window {
    google?: { accounts: { id: GsiId } };
  }
}

const SCRIPT_URL = 'https://accounts.google.com/gsi/client';
let loading: Promise<GsiId> | null = null;

function load(): Promise<GsiId> {
  loading ??= new Promise<GsiId>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.google ? resolve(window.google.accounts.id) : reject(new Error('No Google library')));
    script.onerror = () => reject(new Error('Could not load Google sign-in'));
    document.head.append(script);
  }).catch((err: unknown) => {
    // Lets the next attempt try again, for example once back online.
    loading = null;
    document.querySelector(`script[src="${SCRIPT_URL}"]`)?.remove();
    throw err;
  });
  return loading;
}

export function createGoogleIdentity(clientId: string): GoogleIdentity {
  return {
    async renderButton(element, onCredential, onClick) {
      const id = await load();
      id.initialize({
        client_id: clientId,
        callback: (response: { credential: string }) => onCredential(response.credential),
        ux_mode: 'popup',
        itp_support: true,
      });
      element.replaceChildren();
      id.renderButton(element, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        text: 'signin_with',
        click_listener: onClick,
      });
    },
    disableAutoSelect: () => window.google?.accounts.id.disableAutoSelect(),
  };
}
