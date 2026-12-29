// Light or dark (task 5.5): as the system has it, unless chosen otherwise on this device. The `.dark`
// class on the page switches the colour tokens of index.css. The script in index.html does the same
// for the first paint; theme.test.ts holds the two together.
export type ThemePreference = 'system' | 'light' | 'dark';

const KEY = 'theme';
// The browser's bar: the app's green, or the surface colour of the dark theme.
const BAR = { light: '#0f766e', dark: '#1e293b' };

const systemDark = () => window.matchMedia?.('(prefers-color-scheme: dark)');

// A choice the device would not store. It counts over what is stored, which is older.
let unsaved: ThemePreference | null = null;

export function themePreference(): ThemePreference {
  if (unsaved) return unsaved;
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

function apply() {
  const preference = themePreference();
  const dark = preference === 'dark' || (preference === 'system' && Boolean(systemDark()?.matches));
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[dark ? 'dark' : 'light']);
}

export function setThemePreference(preference: ThemePreference) {
  try {
    if (preference === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, preference);
    unsaved = null;
  } catch {
    unsaved = preference; // holds until the app is closed
  }
  apply();
}

// Call once at start. Returns how to stop following the system.
export function initTheme() {
  apply();
  const system = systemDark();
  system?.addEventListener('change', apply);
  return () => system?.removeEventListener('change', apply);
}
