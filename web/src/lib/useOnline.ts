import { useSyncExternalStore } from 'react';

function subscribe(changed: () => void) {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
}

// Whether the browser has a connection. Signing in says nothing about that afterwards.
export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine);
