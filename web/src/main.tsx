import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App.tsx';
import { createApiClient } from './api/client';
import { AuthProvider, type AuthProviderProps } from './auth/AuthProvider';
import { createGoogleIdentity } from './auth/google';
import { createProfileStore } from './auth/profileStore';
import { startRedirect, takeRedirectReturn } from './auth/redirect';
import type { User } from './auth/useAuth';
import { DataProvider } from './data/DataProvider';
import { createOfflineQueue, idbStore } from './data/offlineQueue';
import { createAppQueryClient, onSentToCache, persistCache } from './data/queryClient';
import './index.css';
import { initTheme } from './ui/theme';

initTheme();

const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const url = import.meta.env.VITE_GAS_URL;
const session: AuthProviderProps['session'] = { current: null };

// The queue and the query cache report auth errors to AuthProvider, which fills the ref in.
const authErrorRef: AuthProviderProps['authErrorRef'] = { current: null };
const onAuthError = (code: 'UNAUTHENTICATED' | 'FORBIDDEN') => authErrorRef.current?.(code);

const api = createApiClient({ url, getToken: () => session.current });
const store = idbStore();
const queryClient = createAppQueryClient(onAuthError);
const queue = createOfflineQueue(store, api, { onAuthError, onSent: onSentToCache(queryClient) });
const cache = persistCache(queryClient, store, 1000, queue.owner);

const auth: AuthProviderProps = {
  google: createGoogleIdentity(clientId),
  startRedirect: (loginHint, options) => startRedirect(window, clientId, loginHint, options),
  // Before HashRouter renders, because both use the URL fragment.
  redirectResult: takeRedirectReturn(window, clientId),
  getMe: (token) => createApiClient({ url, getToken: () => token }).call<User>('getMe'),
  store: createProfileStore(store),
  session,
  clearLocalData: async () => {
    await queue.clear();
    await cache.clear();
  },
  pendingCount: () => queue.pendingCount(),
  authErrorRef,
};

const root = createRoot(document.getElementById('root')!);
const render = () =>
  root.render(
    <StrictMode>
      <HashRouter>
        <AuthProvider {...auth}>
          <QueryClientProvider client={queryClient}>
            <DataProvider api={api} queue={queue} clearCache={cache.clear} saveCache={cache.save}>
              <App />
            </DataProvider>
          </QueryClientProvider>
        </AuthProvider>
      </HashRouter>
    </StrictMode>,
  );

// Cached data first, so an offline start has something to show. Never wait long for it.
void Promise.race([cache.restored, new Promise((resolve) => setTimeout(resolve, 2000))]).then(render);
