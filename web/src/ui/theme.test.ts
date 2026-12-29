import { readFileSync } from 'node:fs';
import { initTheme, setThemePreference, themePreference } from './theme';

let systemDark: boolean;
let listeners: (() => void)[];
let stop: () => void;

const dark = () => document.documentElement.classList.contains('dark');
const bar = () => document.querySelector('meta[name="theme-color"]')!.getAttribute('content');
const system = (next: boolean) => {
  systemDark = next;
  listeners.forEach((listener) => listener());
};

beforeEach(() => {
  // Forgets a choice an earlier test could not write.
  vi.stubGlobal('matchMedia', undefined);
  setThemePreference('system');
  systemDark = false;
  listeners = [];
  localStorage.clear();
  document.documentElement.className = '';
  document.head.innerHTML = '<meta name="theme-color" content="#0f766e">';
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return systemDark;
    },
    addEventListener: (_: string, listener: () => void) => listeners.push(listener),
    removeEventListener: (_: string, listener: () => void) => (listeners = listeners.filter((l) => l !== listener)),
  }));
  stop = () => {};
});
afterEach(() => {
  stop();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('follows the system until something else is chosen', () => {
  stop = initTheme();
  expect(themePreference()).toBe('system');
  expect(dark()).toBe(false);
  system(true);
  expect(dark()).toBe(true);
  expect(bar()).toBe('#1e293b');
  system(false);
  expect(dark()).toBe(false);
  expect(bar()).toBe('#0f766e');
});

it('keeps what was chosen, whatever the system does', () => {
  stop = initTheme();
  setThemePreference('dark');
  expect(dark()).toBe(true);
  system(true);
  system(false);
  expect(dark()).toBe(true);

  setThemePreference('light');
  system(true);
  expect(dark()).toBe(false);

  setThemePreference('system');
  expect(dark()).toBe(true);
});

it('remembers the choice on this device', () => {
  setThemePreference('dark');
  document.documentElement.className = '';
  stop = initTheme();
  expect(themePreference()).toBe('dark');
  expect(dark()).toBe(true);
});

it('switches when a choice cannot be written over the one that was', () => {
  setThemePreference('light');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('full');
  });
  stop = initTheme();
  setThemePreference('dark');
  expect(themePreference()).toBe('dark');
  expect(dark()).toBe(true);
});

it('still switches when the device allows no storage', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('full');
  });
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('denied');
  });
  stop = initTheme();
  setThemePreference('dark');
  expect(dark()).toBe(true);
});

it('follows the system from the first paint when storage cannot be read', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('denied');
  });
  systemDark = true;
  new Function(/<script>([\s\S]*?)<\/script>/.exec(readFileSync('index.html', 'utf8'))![1])();
  expect(dark()).toBe(true);
});

// The page shows before the app's script runs, so index.html sets the theme itself.
it.each([
  [null, false, false],
  [null, true, true],
  ['dark', false, true],
  ['light', true, false],
])('sets the theme from the first paint (stored %s, system dark %s)', (stored, prefers, expected) => {
  if (stored) localStorage.setItem('theme', stored);
  systemDark = prefers;
  const script = /<script>([\s\S]*?)<\/script>/.exec(readFileSync('index.html', 'utf8'))![1];
  new Function(script)();
  expect(dark()).toBe(expected);
});
