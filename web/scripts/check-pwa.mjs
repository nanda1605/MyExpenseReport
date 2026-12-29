// Checks the production build as an installed app (task 5.6): the size of the first load, what is
// precached, and [US-5] in a real browser with no network. Run: npm run test:pwa
// Google and the server are stand-ins, so it needs no account and sends nothing anywhere.
// Needs Google Chrome.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { jsPDF } from 'jspdf';
import { chromium } from 'playwright';
import { build, preview } from 'vite';

const BASE = '/app/';
const OUT = 'dist-check';
const PORT = 4179;
const APP = `http://localhost:${PORT}${BASE}`;
const CLIENT_ID = 'check-client';
const SERVER = 'https://server.invalid/exec';
const EMAIL = 'alex@example.com';
const FIRST_LOAD_LIMIT = 250 * 1024;

const step = (text) => console.log(`✓ ${text}`);

// These win over .env files, so the checked build never talks to a real server.
Object.assign(process.env, { VITE_BASE: BASE, VITE_GOOGLE_CLIENT_ID: CLIENT_ID, VITE_GAS_URL: SERVER });
await build({ logLevel: 'error', build: { outDir: OUT, emptyOutDir: true } });

// --- The build ---

const read = (path) => readFile(`${OUT}/${path}`);
const html = String(await read('index.html'));
const firstLoad = [...html.matchAll(/(?:src|href)="\/app\/([^"]+\.(?:js|mjs))"/g)].map((m) => m[1]);
assert(firstLoad.some((f) => f.startsWith('assets/')), 'no entry script found in index.html');
const sizes = await Promise.all(firstLoad.map(async (f) => gzipSync(await read(f)).length));
const total = sizes.reduce((a, b) => a + b, 0);
assert(total <= FIRST_LOAD_LIMIT, `the first load has ${total} bytes of script, gzipped`);
step(`first load: ${(total / 1024).toFixed(1)} KB of script, gzipped (limit 250)`);

const assets = (await readdir(`${OUT}/assets`)).map((f) => `assets/${f}`);
const scripts = await Promise.all(
  assets.filter((f) => /\.m?js$/.test(f)).map(async (f) => ({ name: f, text: String(await read(f)) })),
);
// A text each heavy library is sure to contain.
for (const [library, marker] of [
  ['pdf.js', 'GlobalWorkerOptions'],
  ['Recharts', 'recharts-wrapper'],
  ['jsPDF', 'addImage'],
]) {
  const holding = scripts.filter((s) => s.text.includes(marker)).map((s) => s.name);
  assert(holding.length > 0, `${library} was not found in the build: has the marker changed?`);
  // The app's own code names what it calls in a library, so only a large share would be a leak.
  if (library !== 'jsPDF') assert(!holding.some((f) => firstLoad.includes(f)), `${library} is in the first load`);
}
assert(!firstLoad.some((f) => /jspdf|pdf-|Chart/i.test(f)), 'a heavy library is loaded at the start');
step('pdf.js, Recharts and jsPDF are loaded on demand');

// jsPDF would bring these for doc.html() and SVG images, which the app does not use.
for (const [library, marker] of [
  ['html2canvas', 'html2canvas'],
  ['DOMPurify', 'DOMPurify'],
]) {
  const holding = scripts.filter((s) => s.text.includes(marker) && s.text.length > 20_000);
  const own = holding.filter((s) => !/jspdf/i.test(s.name));
  assert.equal(own.length, 0, `${library} is in the build: ${own.map((s) => s.name)}`);
}
step('no unused parts of jsPDF in the build');

const worker = String(await read('sw.js'));
const missing = assets.filter((f) => !worker.includes(`"${f}"`));
assert.deepEqual(missing, [], 'not precached, so missing offline');
step(`all ${assets.length} files under assets/ are precached`);

// --- [US-5] in the browser ---

const today = new Date();
const pad = (n) => String(n).padStart(2, '0');
const date = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
const at = today.toISOString();
const category = { id: 'food', name: 'Food', type: 'expense', icon: '🍞', color: '#c2410c', order: 1, archived: false };
const rows = [
  {
    id: 'seen-before', date, type: 'expense', amountCents: 1234, category: 'food', note: 'seen before',
    source: 'manual', createdBy: EMAIL, createdByName: 'Alex', updatedBy: EMAIL, hash: 'h', createdAt: at,
    updatedAt: at, deleted: false,
  },
];
const added = []; // the id of every add that reached the server
let offline = false;

const answer = (action, payload) => {
  switch (action) {
    case 'getMe':
      return { email: EMAIL, displayName: 'Alex', role: 'owner', color: '#0f766e', active: true };
    case 'listCategories':
      return [category];
    case 'listTransactions':
      return rows.filter((r) => r.date >= payload.from && r.date <= payload.to);
    case 'getSettings':
      return { currency: 'EUR', locale: 'de-DE', weekStart: 1, openingBalanceCents: 0 };
    case 'getBalanceBefore':
      return { cents: 0 };
    case 'addTransaction':
      added.push(payload.id);
      if (!rows.some((r) => r.id === payload.id)) rows.push(payload);
      return payload;
    default:
      return [];
  }
};

const token = (nonce) => {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const claims = { email: EMAIL, aud: CLIENT_ID, nonce, exp: Math.floor(Date.now() / 1000) + 3600 };
  return `${part({ alg: 'none' })}.${part(claims)}.check`;
};

// Google's sign-in library, as far as the app uses it: a button that signs in.
const googleScript = () => `
  let settings;
  window.google = { accounts: { id: {
    initialize: (given) => { settings = given; },
    renderButton: (element, options) => {
      const button = document.createElement('button');
      button.textContent = 'Sign in with Google';
      button.onclick = () => { options.click_listener(); settings.callback({ credential: ${JSON.stringify(token('popup'))} }); };
      element.replaceChildren(button);
    },
    disableAutoSelect: () => {},
  } } };`;

const serve = () => preview({ logLevel: 'error', build: { outDir: OUT }, preview: { port: PORT, strictPort: true } });
let server = await serve();
// Stopped for the offline part: Chrome's offline mode alone may leave the service worker able to
// fetch a file that is missing from the precache.
const stop = async () => {
  server?.httpServer.closeAllConnections();
  await server?.close();
  server = undefined;
};
let browser;
let page;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route(
    (url) => url.origin !== new URL(APP).origin,
    async (route) => {
      if (offline) return route.abort('internetdisconnected');
      const request = route.request();
      const url = new URL(request.url());
      if (url.href === SERVER) {
        const { action, payload } = JSON.parse(request.postData());
        return route.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, data: answer(action, payload) }),
        });
      }
      // Google's sign-in page: straight back to the app with a token, as for a signed-in browser.
      if (url.pathname === '/o/oauth2/v2/auth') {
        const { redirect_uri, state, nonce } = Object.fromEntries(url.searchParams);
        const back = `${redirect_uri}#${new URLSearchParams({ state, id_token: token(nonce) })}`;
        return route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>` });
      }
      return route.fulfill({ contentType: 'text/javascript', body: googleScript() });
    },
  );

  const errors = [];
  const open = async () => {
    const next = await context.newPage();
    next.setDefaultTimeout(15_000);
    next.on('pageerror', (error) => errors.push(error.message));
    return next;
  };
  // A day's entries are listed once it is tapped.
  const openToday = () => page.locator('button[aria-current="date"]').click();
  const tab = (name) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click();

  // First visit: sign in as a return from Google would, and see this month.
  page = await open();
  await page.goto(APP);
  await page.evaluate(() => localStorage.setItem('auth.pending', JSON.stringify({ state: 's', nonce: 'n', route: '', at: Date.now() })));
  await page.goto('about:blank');
  await page.goto(`${APP}#${new URLSearchParams({ state: 's', id_token: token('n') })}`);
  await page.getByRole('button', { name: 'Food' }).waitFor();
  await tab('Calendar');
  await openToday();
  await page.getByText('seen before').waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The cache is written at most once a second.
  await page.waitForTimeout(2500);
  step('signed in, with this month on screen and the app installed');

  // Cold start: the app is closed, the network goes, and it is opened again.
  await page.close();
  offline = true;
  await stop();
  await context.setOffline(true);
  page = await open();
  await page.goto(APP);
  await page.getByText("You're offline. Showing saved data.").waitFor();
  await tab('Calendar');
  await openToday();
  await page.getByText('seen before').waitFor();
  step('offline cold start: no sign-in wall, and the cached month is there');

  await tab('Input');
  for (const amount of ['2,50', '3,75']) {
    await page.getByLabel('Amount', { exact: true }).fill(amount);
    await page.getByRole('button', { name: 'Food' }).click();
    await page.getByRole('button', { name: 'Add', exact: true }).click();
  }
  await tab('Calendar');
  await openToday();
  await page.getByText('2,50').first().waitFor();
  await page.getByText('3,75').first().waitFor();
  assert.equal(added.length, 0);
  step('two entries queued offline and shown in the calendar');

  // The screens loaded on demand, none of them opened while there was a connection.
  await tab('Report');
  await page.locator('.recharts-wrapper').waitFor();
  await page.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  await page.getByRole('button', { name: 'Save PDF' }).waitFor();
  step('offline: the report chart and the PDF export load');

  await tab('Other');
  await page.getByRole('link', { name: /import/i }).first().click();
  const statement = new jsPDF();
  statement.text('not a bank statement', 10, 10);
  await page.locator('input[type=file]').setInputFiles({
    name: 'statement.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(statement.output('arraybuffer')),
  });
  // Said only once pdf.js and its worker have opened the file and found no statement they know.
  await page.getByText('This PDF statement cannot be read.').waitFor();
  step('offline: the import screen opens and reads a PDF');

  // Back online. A start without a connection has no token, so signing in again is one tap.
  server = await serve();
  offline = false;
  await context.setOffline(false);
  await page.getByRole('link', { name: 'Sign in under Other' }).click();
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.getByRole('link', { name: 'Sign in under Other' }).waitFor({ state: 'detached' });
  const deadline = Date.now() + 30_000;
  while (added.length < 2) {
    assert(Date.now() < deadline, `after 30 s the server had ${added.length} of the 2 queued entries`);
    await page.waitForTimeout(100);
  }
  // Long enough for a second send of the same entry to show up, also after another start.
  await page.reload();
  await page.waitForTimeout(3000);
  assert.equal(added.length, 2, `the server got ${added.length} adds`);
  assert.equal(new Set(added).size, 2);
  step('reconnected and signed in: both entries synced once');

  assert.deepEqual(errors, [], 'errors in the page');
} catch (error) {
  if (page && !page.isClosed()) console.error(`At ${page.url()}:\n${await page.locator('body').innerText().catch(() => '')}`);
  throw error;
} finally {
  await browser?.close();
  await stop();
}
