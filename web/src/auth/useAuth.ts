import { createContext, useContext } from 'react';

export interface User {
  email: string;
  displayName: string;
  role: string;
  color: string;
}

// offline: a stored profile, but the server cannot be reached. expired: signed in before, needs a
// new token. Both show the app read-only.
export type AuthStatus = 'signedOut' | 'checking' | 'offline' | 'ready' | 'forbidden' | 'expired';

export interface Auth {
  token: string | null;
  user: User | null;
  status: AuthStatus;
  error: string | null;
  signIn(): void;
  signOut(): void;
  markExpired(): void;
  markForbidden(): void;
}

export const AuthContext = createContext<Auth | null>(null);

export type RenderGoogleButton = (element: HTMLElement) => Promise<void>;
export const GoogleButtonContext = createContext<RenderGoogleButton | null>(null);

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth needs an AuthProvider');
  return auth;
}
