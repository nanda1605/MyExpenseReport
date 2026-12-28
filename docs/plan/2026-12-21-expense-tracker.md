# Expense Tracker Implementation Plan

> Source: `Specification/SPEC.md` (v0.1). Execute with `skill-executing-plans` or `skill-subagent-driven-development`.
> Task markers: `[US-x]` = spec acceptance criterion (see Traceability), `[P]` = parallel-safe, `[CHECKPOINT]` = increment deployable, commit-and-report boundary.

## Goal
A mobile-first installable PWA for a two-person family to record income/expenses, import bank statements (CSV, then PDF), and see calendar and report views. Data lives in a private Google Sheet. The UI is static on GitHub Pages. Cost is €0.

## Architecture
```
PWA (React/Vite/TS, GitHub Pages) ──POST text/plain JSON + Google ID token──► Apps Script Web App ──► Google Sheet
```
- **Thin server, rich client.** Apps Script does auth, validation, locking and CRUD only. Aggregation (calendar totals, reports, balances) is pure TypeScript on the client, so it is unit-testable.
- **Money is integer cents** inside all logic (`amountCents`). It is converted to a decimal only at the Sheet and UI boundary. This avoids float drift and makes "annual = sum of months" exactly provable.
- **Server-authoritative identity.** `createdBy`/`updatedBy` come from the verified token only.
- **Offline.** TanStack Query cache is persisted to IndexedDB. Writes go through a persistent queue with client-generated UUIDs, which makes retries idempotent.
- **Dedupe hash** is computed on the client for preview. The server recomputes it. Both implementations are checked against one shared vector file, `shared/hash-vectors.json`, so they cannot drift.
- **GAS code is plain JS** (`.gs`-compatible, clasp-pushed) with pure logic in `module.exports`-guarded files, so Vitest can test it in Node.

## Tech stack
React 18 (pinned `react@18 react-dom@18`; the Vite template defaults to 19), TypeScript (strict), Vite, Tailwind CSS **v3** (pinned `tailwindcss@3`; v4 has no `init -p`/`tailwind.config.js`), Recharts, `jspdf`, `react-router-dom@6` with **HashRouter** (reloading a sub-route works on GitHub Pages without a 404 fallback; the manifest `start_url` stays the Vite `base`), TanStack Query + `idb-keyval`, PapaParse, pdf.js (`pdfjs-dist`), `vite-plugin-pwa`, Vitest + Testing Library + `fake-indexeddb`, Google Identity Services, Google Apps Script + clasp, GitHub Actions.

## Global Constraints (copied from spec; apply to every task)
- Stack is LOCKED: React + TypeScript + Vite + Recharts (PWA), GitHub Pages, Google Apps Script API, Google Sheets, Google Sign-In (§2).
- Cost €0; repo public, **no secrets/data in repo**; Sheet stays private; HTTPS only (§2, §6).
- Currency EUR; locale de-DE number format `1.234,56`; date import formats `dd.MM.yyyy`; week starts Monday (§3 Settings, §4.2, §4.3).
- API: JSON via POST with `text/plain` body; every request carries Google ID token; server verifies signature/audience/expiry and email ∈ active Users; responses `{ok, data | error}` (§5).
- `createdBy` is set server-side from verified token, never from client input; writes use `LockService`; users are added and deactivated by an owner on an owner-only Users screen (name + email), which writes the Users tab; only the very first owner row is created by hand during setup (§5).
- **One shared family ledger:** income and expense of both members are tracked as a single account (no per-member accounts, no transfers). `createdBy` only attributes who entered a transaction; balances and reports default to everyone. The `account` column stays in the schema for spec compatibility but is unused.
- **No recurring or auto-generated transactions** (user decision, overriding the spec's recurring item and `runRecurring`): every transaction comes from manual entry or a statement import.
- Bundle: lazy-load heavy libraries (`pdfjs-dist`, Recharts, `jspdf`) with dynamic `import()` so the first-load target holds; the Lighthouse check in 5.6 verifies it (§6).
- Soft deletes only (`deleted` flag); import batches are undoable by any family member (§4.2, §4.5a, §6).
- Performance: first load < 3 s on 4G; submit feedback < 1 s (optimistic UI); load per month and cache (§6).
- Compatibility: iOS Safari + Android Chrome primary; touch targets ≥ 44 px; contrast AA; no colour-only meaning (§6).
- **Category identity:** `Transaction.category`, `Rule.category`, and `Budget.category` store `Category.id`; names are display-only, so renaming never orphans history. `addTransaction`/`updateTransaction` accept archived categories (archiving only hides them from the grid, so an op queued before the partner archives a category still applies) but reject unknown ids. `applyRules` returns a category id. The seed in 1.5 gives each category a stable id.
- Statements parsed client-side only; the server receives parsed rows (§2, §6).
- Entry in <10 s; toast + Undo for 5 s; form resets but keeps date (§1, §4.1).
- Project layout: `/web` (`src/features/{input,calendar,reports,budget,import,settings}`), `/gas` (`Code.gs`, `authGas.gs`, `sheetsRepo.gs` plus the pure `*.js` modules; renamed from the spec's `auth.gs`/`sheets.gs` because clasp maps `foo.js` and `foo.gs` to one Apps Script file name and two files cannot declare the same global), `/.github/workflows/deploy.yml`, `/docs` (§7).

## Open items from spec §10: defaults taken
- [ASSUMPTION: Bank + sample statements are not yet available, so M4 builds a **generic CSV** parser with user column mapping and a pluggable PDF "bank profile" interface. The first concrete bank profile is deferred to task 4.9, which is blocked until samples are supplied.]
- Decision (user): the owner adds the partner (name + email) on an owner-only Users screen (task 2.10c); only the first owner row is entered by hand in the Users tab (task 1.8 doc).
- [ASSUMPTION: Members can view and edit each other's entries, with `updatedBy` audit, per the spec default.]
- Decision (user): one shared family account; no per-member accounts or transfers (see Global Constraints). The `account` column is unused.
- Decision (user, confirmed): owner-only settings are `currency`, `locale`, `weekStart` and `openingBalanceCents`.
- Decision (user, confirmed): opening balance lives in Settings (`openingBalanceCents`, default 0). "Previous balance" = opening balance + net of all non-deleted transactions dated before the period start.
- Decision (user): no recurring or auto-generated transactions; task 5.2 is removed.

## Traceability (spec §9)
| US | Criterion |
|---|---|
| US-1 | Expense on phone appears in Sheet ≤ 3 s and in Calendar for that date |
| US-2 | Import of 120 rows with 10 existing adds 110, skips 10; undo removes exactly those 110 |
| US-3 | Annual report total = sum of 12 monthly reports = Sheet SUM |
| US-4 | A different Google account cannot read or write |
| US-5 | Offline: view cached months, queue new entries |

## Conventions for every task
- Run from repo root. `npm --prefix web test -- --run` runs the web tests and `npm --prefix gas test -- --run` runs the GAS tests. Both must be green before each commit.
- Commit message footer: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Never push on red. Push at each `[CHECKPOINT]` only (exception: the 1.6b spike may publish a throwaway page with `gh-pages`).
- Structural moves (renames/extractions) are separate commits that come before behavior changes.
- **`[P]`** means: safe to run in parallel with the other `[P]` tasks of the same milestone, only after every task it **Consumes** is done, and it shares no file with them. Tasks that edit a shared file (`gas/handlers.js`, `web/src/app/routes.tsx`, `InputForm.tsx`) are never `[P]`.
- **Dependencies:** install each remaining runtime dependency in the first task that imports it (`npm --prefix web i <pkg>`): `idb-keyval` and `@tanstack/react-query-persist-client` (2.4), `recharts` (3.2), `papaparse` (4.1), `pdfjs-dist` (4.7), `jspdf` (5.4); `vite-plugin-pwa` (1.8).
- **Routing:** Task 2.10b creates `web/src/app/routes.tsx` with stubs for every tab and sub-route. Any task that builds a routed screen replaces its stub and lists `routes.tsx` in its Files.
- **GAS handlers:** each GAS module exports `make<Module>Handlers({repo, lock, ...})`; `gas/handlers.js` (created in 1.3 with the built-ins) composes them. A task that adds an action registers it there and tests the registration; it also adds its module's factory to `factories` in `Code.gs` (and lists `Code.gs` in its Files).
- **Execution order:** 2.10b is numbered late but is a prerequisite of 2.5, 2.9 and 2.10 (it creates `routes.tsx`); run it right after 2.4.
- **GAS modules and globals:** Apps Script has no `require` and one shared global namespace. Each file therefore defines exactly one top-level PascalCase const named after the module (`Router`, `Auth`, `Sheets`, `Hash`, `Transactions`, `Handlers`, …; its functions are properties of it) and ends with the guarded `module.exports`. Modules **never import each other**: dependencies (`repo`, `lock`, `txHash`, `mapping`, …) are injected through the factories, and `Code.gs` and the tests do the wiring. Later tasks' bare function names (`ok`, `fail`, `route`, `HEADERS`, …) mean `Router.ok`, `Router.fail`, `Router.route`, `Sheets.HEADERS`, ….
- **Every task:** write the failing test first, run it and see RED, implement, see GREEN, commit. Where a task lists only tests, that sequence still applies.
- **Dates on the client are local `YYYY-MM-DD`**, built from local date parts via `web/src/lib/dates.ts` (`todayLocal()`, `formatLocalDate(d)`). Never use `toISOString()` for date-only values (it is UTC and shifts the day near midnight).
- **Error semantics (apply everywhere):** `NETWORK` and `INTERNAL` are retryable; `UNAUTHENTICATED` means re-sign-in; `FORBIDDEN` means not authorised; `VALIDATION`, `NOT_FOUND` and `UNKNOWN_ACTION` are permanent failures.

---

# M1 – Foundation

### Task 1.1 – Scaffold web + gas workspaces
**Files:** create `web/` (Vite react-ts), `web/vitest.config.ts`, `web/src/test/setup.ts`, `gas/package.json`, `gas/vitest.config.js`, `web/src/App.test.tsx`, `web/src/lib/dates.ts`, `web/src/lib/dates.test.ts`, `gas/.claspignore`, root `.gitignore` additions (`node_modules`, `dist`, `.clasp.json`, `.env`, `.env.local`, `.env.*.local`, `.DS_Store`; `web/.env.example` stays committed).
**Interfaces:** produces the npm scripts `test` (`vitest`), `build`, `lint`, `typecheck` in `web/`, and `test` (`vitest`) in `gas/`. They are set explicitly in steps 1 and 5, because the Vite template has no `test`/`typecheck` and `npm init` gives a failing placeholder `test`.
Steps:
1. `npm create vite@latest web -- --template react-ts`, then `cd web && npm i react@18 react-dom@18 react-router-dom@6 @tanstack/react-query && npm i -D @types/react@18 @types/react-dom@18 vitest @testing-library/react @testing-library/jest-dom @testing-library/user-event jsdom fake-indexeddb tailwindcss@3 postcss autoprefixer && npx tailwindcss init -p`; then add `"test": "vitest"` and `"typecheck": "tsc -b --noEmit"` to the `scripts` of `web/package.json`.
2. `web/vitest.config.ts`:
```ts
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  test: { environment: 'jsdom', setupFiles: ['./src/test/setup.ts'], globals: true },
});
```
3. `web/src/test/setup.ts`: `import '@testing-library/jest-dom'; import 'fake-indexeddb/auto';`
4. Smoke test `web/src/App.test.tsx` renders `<App/>`, so that RED fails until App exists with the text "Expense Tracker". Run `npm --prefix web test -- --run`. Expect RED, then adjust `App.tsx` and expect GREEN.
5. In `gas/`, `npm init -y && npm i -D vitest`, then set `"test": "vitest"` in `gas/package.json`. Add a trivial passing test to prove the runner works. Add `gas/.claspignore` excluding `*.test.js`, `package.json`, `node_modules/**`, `vitest.config.js`. All `.gs`/`.js` files share ONE global namespace in Apps Script, so every top-level name must be unique (one PascalCase const per file, see the Conventions); add a test in `gas/` that loads all files and fails on duplicate top-level names. Pure files end with `if (typeof module !== 'undefined') module.exports = {...}`.
6. Confirm `"strict": true` is set in `web/tsconfig.app.json` (the template sets it; the root tsconfig only holds references). Add `web/src/lib/dates.ts` + test (see Conventions).
7. **Colour tokens (so dark mode in 5.5 needs no retrofit):** in `web/src/index.css` define semantic CSS variables (`--bg`, `--fg`, `--surface`, `--expense`, `--income`, `--accent`, `--muted`) with a `.dark` override block, and map them in `web/tailwind.config.js` (`darkMode:'class'`, `theme.extend.colors`). Every component from 1.7 onward uses these tokens, never raw colour classes.
Commit: `chore: scaffold web (Vite/React/TS/Tailwind/Vitest) and gas workspaces`

### Task 1.2 – Money & locale utilities
**Files:** `web/src/lib/money.ts`, `web/src/lib/money.test.ts`
**Produces:**
```ts
export const toCents: (decimal: number | string) => number;       // "12,34" | 12.34 -> 1234 (a string is de-DE; a number is a decimal value); throws RangeError on an unparseable string (use parseLocaleAmount where null is wanted)
export const parseAmount: (s: string, decimal: ',' | '.') => number | null;   // explicit decimal separator, for bank files: ("12.34",'.') -> 1234; ("1.234,56",',') -> 123456; ("1,234.56",'.') -> 123456
export const fromCents: (cents: number) => number;                // 1234 -> 12.34
export const formatEUR: (cents: number) => string;                // 123456 -> "1.234,56 €"
export const parseLocaleAmount: (s: string) => number | null;     // "1.234,56" -> 123456 (cents); "abc" -> null
```
Steps:
1. Write tests: `toCents(0.1+0.2)===30`, `toCents("1.234,56")===123456`, `formatEUR(123456)` contains `1.234,56`, `parseLocaleAmount("-12,50")===-1250`, `parseLocaleAmount("")===null`. Run → RED.
2. Implement. Use `Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'})`. `toCents` uses `Math.round(x*100)`. **One semantics for strings:** `toCents(string)` delegates to `parseLocaleAmount` (de-DE: `.` = thousands, `,` = decimal), so `"1.234"` → 123400 in both. A JS `number` input is treated as a decimal value. Add a test pinning `toCents("1.234") === parseLocaleAmount("1.234")`, and a test that `toCents("abc")` throws `RangeError`. `parseLocaleAmount(s)` is `parseAmount(s, ',')`; test `parseAmount` for both separators, a negative value, and garbage → `null`.
3. GREEN → commit: `feat(web): integer-cent money helpers with de-DE formatting`

### Task 1.3 – GAS response envelope + router
**Files:** `gas/Code.gs`, `gas/router.js`, `gas/router.test.js`, `gas/handlers.js`, `gas/handlers.test.js` (`handlers.js` is created here: `Handlers.build(deps) -> {action: handler}` starting with the built-ins `getMe` and `listUsers`, so the 1.8 deploy has a working map; `Code.gs` builds the map lazily inside `doPost` via `getHandlers_()`, never at load time, because Apps Script file load order is not dependency order; later tasks add entries)
**Produces:**
```js
// router.js (all functions are properties of the single global `Router`)
function ok(data) -> {ok:true, data}
function fail(code, message) -> {ok:false, error:{code, message}}
function route(request, handlers, deps) -> envelope   // request = {action, token, payload}
// deps = { verifyToken(token) -> {email, name} | throws, getUser(email) -> user|null }
// handler signature (used by every later GAS task): handler(payload, ctx:{user:{email,displayName,role,color}} /* the full Users row returned by getUser */) -> data | throws
// errors: handlers signal failures by throwing `{code, message}` (code ∈ VALIDATION|FORBIDDEN|NOT_FOUND|…); `route()` maps a thrown error with a known `code` to `fail(code, message)` and anything else to `INTERNAL` (no stack leak). `Router.errors = {validation(msg), forbidden(msg), notFound(msg)}` builds them; `Handlers.build` receives it as `shared.errors`, so modules never import it.
// parseRequest(text) -> {action, token, payload} | throws ValidationError   // pure, in router.js; doPost wraps it so invalid JSON returns fail('VALIDATION') inside the envelope
// order of checks inside route(): authenticate (verifyToken throws -> UNAUTHENTICATED) -> authorise (FORBIDDEN) -> action lookup (UNKNOWN_ACTION) -> handler. Authenticate BEFORE the action lookup so unauthenticated callers cannot probe the action list (test it).
// built-in handler: listUsers() -> [{email, displayName, color}] for any active user (active users only); for an owner it also returns `role` and `active` for every row. Feeds MemberChip colours (2.11) and the Users screen (2.10c)
// built-in handler: getMe() -> {email, displayName, role, color}   // lets the client prove authorisation right after sign-in (US-4)
```
Steps:
1. Tests: unknown action → `fail('UNKNOWN_ACTION')`; missing token → `fail('UNAUTHENTICATED')`; **token verifies but the email is not in Users or is inactive → `fail('FORBIDDEN')` and the handler is NOT called** `[US-4]`; handler throws → `fail('INTERNAL')` with no stack leak; a handler throwing `Router.errors.validation('x')` → `VALIDATION` (likewise `forbidden`, `notFound`); `verifyToken` throwing → `UNAUTHENTICATED`; an unauthenticated call to an unknown action → `UNAUTHENTICATED` (not `UNKNOWN_ACTION`); `parseRequest` on invalid JSON → `VALIDATION`.
2. RED → implement → GREEN.
3. `Code.gs` `doPost(e)`: `parseRequest(e.postData.contents)` (a thrown `ValidationError` becomes `fail('VALIDATION')`), then `route(...)`, then `ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON)`.
Commit: `feat(gas): request router with auth gate and response envelope`

### Task 1.4 – GAS token verification [US-4]
**Files:** `gas/Code.gs` (wire `deps.verifyToken` from `Auth` + `AuthGas`), `gas/authGas.gs` (global `AuthGas`: the `CacheService`/`UrlFetchApp` bindings), `gas/auth.js` (pure, global `Auth`), `gas/auth.test.js`
**Produces:** `verifyIdToken(token, clientId, fetchFn, nowSec) -> {email, name}`. It calls `https://oauth2.googleapis.com/tokeninfo?id_token=…` via the injected `fetchFn`. It throws if `aud !== clientId`, `exp <= nowSec`, `email_verified !== 'true'`, or the HTTP status is not 200. Results are cached in `CacheService` by token hash for 5 min.
Steps: tests with a stubbed `fetchFn` for each rejection (wrong aud, expired, unverified, 400) plus the happy path → RED → implement → GREEN.
`CLIENT_ID` is read from Script Properties (not the repo). Also check `iss ∈ {accounts.google.com, https://accounts.google.com}`. Cache TTL = `min(5 min, exp − now)`. Note in a code comment that `tokeninfo` is documented by Google as a debug endpoint; acceptable at two users, revisit if usage grows (alternative: verify the JWT signature against Google's JWKS). Only the `*.gs` files (never the pure `*.js` files) touch `SpreadsheetApp`/`CacheService`/`UrlFetchApp`/`LockService`; `Code.gs` builds the injected `deps` and is covered by the manual smoke test in `docs/setup.md` (sign in, call `getMe`; also redeploy and call again to confirm there is no load-order `ReferenceError`).
Commit: `feat(gas): verify Google ID tokens (aud/exp/email_verified)`

### Task 1.5 – GAS sheet repository + template seeding
**Files:** `gas/sheetsRepo.gs` (global `SheetsRepo`: the Apps Script `repo` implementation), `gas/sheets.js` (pure mapping, global `Sheets`), `gas/sheets.test.js`, `gas/seed.gs` (exception to the one-const rule: it exposes the top-level function `seedSheet()` so it can be run from the editor), `gas/Code.gs` (builds the real `repo`, `lock`, `deps.getUser` via `findUserByEmail`, and passes `HANDLERS` to `route`; manual smoke test in `docs/setup.md`)
**Produces:**
```js
// sheets.js (global `Sheets`): `HEADERS`, `rowToObject`, `objectToRow`, `findUserByEmail`. The repo methods `append`, `updateRow`, `findRowById`, `readColumns`, `readRows` are methods of `SheetsRepo` (sheetsRepo.gs); `seedSheet` lives in seed.gs.
const HEADERS = { Transactions:[...§3 columns...], Categories:[...], Budgets:[...],
  Rules:[pattern, category, order, isRegex, id, deleted], Imports:[batchId, filename, importedAt, importedBy, rowCount, skippedDuplicates, status /* active|undone */, undoneAt],
  Users:[...], Settings:[... incl. importProfiles, openingBalanceCents] }
rowToObject(tab, row, fmtDate) / objectToRow(tab, obj)   // pure; amount stored as decimal, exposed as amountCents; a Date cell is normalised to 'YYYY-MM-DD' via injected fmtDate (Utilities.formatDate in Sheet timezone)
append(tab, objs) / updateRow(tab, rowIndex, obj) / findRowById(tab, id) -> {rowIndex, obj}|null   // the `repo` that 2.2+ inject; Apps Script implementation in `sheetsRepo.gs` (`SheetsRepo`), in-memory fake for tests
readColumns(tab, cols, pred?) -> {rowIndex, ...partial}[]   // reads only the named columns (e.g. id, date, deleted); `pred(partial)` selects rows
readRows(tab, rowIndices) -> obj[]                        // full rows for the given indices (listTransactions = readColumns(date, deleted) then readRows)
findUserByEmail(rows, email) -> user|null                 // pure; case-insensitive; `active` is true only for true/'TRUE'/'true'; Users has no id column and is keyed by email
seedSheet()                                         // creates tabs with frozen header rows, seeds exactly these categories (id = lowercase slug of the name, e.g. `electric-bill`, stable across renames; with icon and colour; the spec's trailing "…" means the user adds more in the app): Expense: Food, Groceries, Clothes, Cosmetic, Sports, Medical, Education, Electric bill, Transportation, Mobile Partner 1, Rent, Mobile Partner 2, Car fuel, Broadband, Bank Charges, EMI, Repairs; Income: Salary, Pocket money, Bonus, Side job, Investment, Extra, Refund; plus Settings (EUR, de-DE, Mon, opening 0)
```
Steps:
1. Tests: `findUserByEmail` is case-insensitive and treats `active` as true only for `true`/`'TRUE'`/`'true'`; round-trip `objectToRow(rowToObject(row))` is identity for each tab; `amountCents` ↔ decimal round-trips (`12.34 ↔ 1234`); booleans/ISO dates are preserved; **a cell holding a JS `Date` (what Sheets returns for auto-converted dates) is normalised to `YYYY-MM-DD` using the injected `fmtDate`, with a test across a DST boundary**; `readColumns` returns the same rows as a full read while touching only the requested columns (assert via a fake range reader that records column spans).
   **Performance rule (US-1, ≤ 50k rows):** list/idempotency/balance reads use `readColumns` (read the `date`/`id`/`deleted` columns first, then only the matching rows) and run **outside** the lock; inside the lock only the final append/update runs, preceded by a re-check of the id/batchId (see 2.2) so retries cannot double-write.
2. RED → implement mapping → GREEN.
3. `seedSheet()` sets every date column (`date`, `createdAt`, `updatedAt`, `importedAt`, …) to plain-text format (`@`) so Sheets does not auto-convert `2026-03-01` to a Date; the read-side normalisation above is the second line of defence. It is not unit-tested (SpreadsheetApp). Verify it manually, including writing and reading back `2026-03-01` and checking it stays a string, and timing `readColumns(['id','date','deleted'])` on a 50k-row dummy sheet (target < 1 s; keep that sheet for 2.2): run it in the Apps Script editor and confirm that all 7 tabs exist and that the categories listed in §3 are seeded. Record the result in `docs/setup.md`.
Commit: `feat(gas): sheet schema mapping and template seeding`

### Task 1.6 – Web API client
**Files:** `web/src/api/client.ts`, `web/src/api/types.ts`, `web/src/api/client.test.ts`
**Consumes:** the envelope from 1.3. **Produces:**
```ts
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
export class ApiError extends Error { code: string }
export function createApiClient(opts: { url: string; getToken: () => string | null; fetchFn?: typeof fetch }):
  { call<T>(action: string, payload?: unknown): Promise<T> }
```
Steps: tests assert that (a) the body is `text/plain;charset=utf-8` JSON `{action, token, payload}`; (b) `{ok:false}` throws `ApiError` with the code; (c) a network failure throws `ApiError('NETWORK')` (the queue in 2.4 depends on this distinction); (d) a non-JSON or non-2xx response (e.g. an HTML quota page) throws `ApiError('INTERNAL')`. RED → implement → GREEN.
Commit: `feat(web): API client for Apps Script web app`

### Task 1.6b – Spike: Google Sign-In in an installed iOS/Android PWA (time-boxed 2 h, do before 1.7)
Question: does GIS (popup vs redirect/`ux_mode`) work inside an installed PWA on iOS Safari (ITP, no third-party cookies) and Android Chrome? Prerequisite: a Google Cloud OAuth client with the Pages origin authorised (do this part of `docs/setup.md` now, ahead of 1.8). Build a throwaway page and deploy it to Pages **manually** (`npx gh-pages -d dist` publishes to the `gh-pages` branch, so set Pages source to that branch for the spike and switch it to "GitHub Actions" in 1.8; or use the temporary workflow from 1.8 if already written), install it to the home screen on both phones, sign in, and record in `docs/decisions/sign-in-spike.md`: which `ux_mode` works, whether the session survives an app restart, and how silent re-auth behaves after the ~1 h token expiry. Task 1.7 must follow the recorded decision. If neither works reliably, stop and re-plan auth (e.g. a redirect flow through the Apps Script page) before continuing.
Commit: `docs: record PWA sign-in spike outcome`

### Task 1.7 – Google Sign-In + app shell + bottom tab bar
**Consumes:** `createApiClient`/`ApiError` (1.6) and the `getMe` built-in (1.3).
**Files:** `web/src/auth/AuthProvider.tsx`, `web/src/auth/AuthProvider.test.tsx`, `web/src/app/AppShell.tsx`, `web/src/app/AppShell.test.tsx`, `web/src/main.tsx`, `web/.env.example` (`VITE_GOOGLE_CLIENT_ID`, `VITE_GAS_URL`)
**Produces:** `useAuth(): { token: string|null; user: {email,displayName,role,color}|null; status:'signedOut'|'checking'|'offline'|'ready'|'forbidden'|'expired'; signIn(): void; signOut(): void; markExpired(): void; markForbidden(): void }`. `AuthProvider` takes injected props `{ clearLocalData(): Promise<void>; pendingCount(): Promise<number>; authErrorRef: MutableRefObject<((code:'UNAUTHENTICATED'|'FORBIDDEN') => void) | null> }` (wired in 2.4; tests pass their own ref). **Breaking the auth↔queue cycle:** `main.tsx` creates the queue first with `onAuthError: code => authErrorRef.current?.(code)`; `AuthProvider` registers `markExpired`/`markForbidden` into that `authErrorRef` in an effect. Task 2.4 edits `AuthProvider.tsx` and `main.tsx` accordingly. After sign-in the provider immediately calls `getMe` (1.3); `FORBIDDEN` → status `forbidden` (this is how `[US-4]` is checked at the 1.8 checkpoint, before any data action exists). **Offline cold start `[US-5]`:** the last verified `user` profile is persisted in IndexedDB so a reload while offline still shows the app with cached data (read-only); the ID token is kept in memory only and is required just for network calls and queue flushes. A token expiring (~1 h) sets status `expired` and prompts re-sign-in without losing queued writes. Status `offline` = stored profile, no usable token, no network: the app is usable read-only; `checking` must never block rendering (if `getMe` cannot run or times out after 5 s, fall back to `offline` when a profile is stored). **On sign-out, or when the signed-in email differs from the stored one, clear the persisted query cache, the offline queue and the stored profile** (shared-device safety for `[US-4]`). If `pendingCount > 0`, sign-out first shows a confirmation ("N unsynced entries will be lost") and offers to cancel and sync first; test both paths. `main.tsx` wraps the app in `HashRouter`, and `AppShell` renders the tabs as `NavLink`s above an `<Outlet/>` (2.10b fills in the routes), Input · Calendar · Report · Budget · Other (§4.6), with ≥ 44 px targets and `aria-current` on the active tab.
Extra tests: offline reload with a stored profile renders the shell (no sign-in wall); signing in as a different email wipes cache, queue and profile.
Steps: tests for the signed-out state (shows the Sign-in button, no tabs), signed-in state (5 tabs, switching works, active tab has `aria-current="page"`), and a `FORBIDDEN` API error (shows the "not authorised" screen). Use an injected GIS stub. RED → implement with `https://accounts.google.com/gsi/client` → GREEN.
Commit: `feat(web): Google sign-in, auth context, bottom-tab app shell`

### Task 1.8 – PWA + GitHub Pages deploy + setup guide [US-4] [CHECKPOINT]
**Files:** `web/vite.config.ts` (`base: process.env.VITE_BASE ?? '/'`, set `VITE_BASE=/<repo-name>/` in the workflow, `vite-plugin-pwa`), `web/src/pwa/manifest.ts` (the exported manifest config that `vite.config.ts` imports), `web/src/pwa/manifest.test.ts`, `web/public/icons/*`, `.github/workflows/deploy.yml`, `docs/setup.md`
Steps:
1. Configure the manifest (name, standalone, theme colour, 192/512 icons, `scope` and `start_url` both equal to the Vite `base`, e.g. `/<repo>/`; assert this in the test) and a Workbox precache. Add a unit test that imports the manifest config and asserts `display==='standalone'` and that both icon sizes exist.
2. `deploy.yml`: on push to `main` (there is no root `package.json`), run `npm --prefix web ci` and `npm --prefix gas ci`, test both, `npm --prefix web run build`, then `actions/upload-pages-artifact` and `actions/deploy-pages`. `VITE_*` values come from repository **variables** (they are public IDs, not secrets).
3. `docs/setup.md` (must also document: after every `clasp push`, create a **new deployment version** via `clasp deploy -i <deploymentId>` so the Web App URL stays the same and serves the new code; a plain push does not update the live URL): create the Sheet, paste in `/gas`, set the Script Properties `CLIENT_ID`, put the owner's own row in the Users tab by hand (bootstrap: email, display name, role `owner`, `active` TRUE; the partner is then added in the app on the Users screen), deploy the Web App ("Execute as me; access: Anyone", with the token as the auth gate), create the OAuth client (authorised origin = the Pages origin), and set the repo variables.
4. Verify: `npm --prefix web run build` succeeds, and `npx vite preview` plus Lighthouse "installable" passes (manual; note the result).
Commit: `feat: PWA manifest/service worker, Pages deploy workflow, setup guide`
**CHECKPOINT:** push. A signed-in shell is deployed. Confirm that a second Google account gets the "not authorised" screen `[US-4]`.

---

# M2 – Core

### Task 2.1 – Transaction model + dedupe hash (shared vectors) [P]
**Files:** `shared/hash-vectors.json`, `web/src/domain/transaction.ts`, `web/src/domain/types.ts`, `web/src/domain/hash.ts`, `web/src/domain/hash.test.ts`, `gas/hash.js`, `gas/hash.test.js`
**Produces:**
```ts
export interface Transaction { id:string; date:string; type:'expense'|'income'; amountCents:number; category:string; note:string; account?:string; source:'manual'|'import'; createdBy:string; createdByName:string; updatedBy:string; importBatchId?:string; hash:string; createdAt:string; updatedAt:string; deleted:boolean }
export function txHash(date:string, amountCents:number, note:string): string  // exported from domain/hash.ts (`Transaction` is exported from domain/transaction.ts); note: trim, lowercase, collapse whitespace, strip diacritics
// domain/types.ts (consumed by 2.3–2.10b and M4)
export interface Category { id:string; name:string; type:'expense'|'income'; icon:string; color:string; order:number; archived:boolean }
export interface Settings { currency:'EUR'; locale:'de-DE'; weekStart:1; openingBalanceCents:number; importProfiles?:string /* JSON */ }
export interface Rule { id:string; pattern:string; category:string; order:number; isRegex:boolean }
export interface Budget { category:string; month:string /* YYYY-MM or 'default' */; amountCents:number }
export interface AppUser { email:string; displayName:string; role:'owner'|'member'; color:string; active:boolean }
export interface ImportBatch { batchId:string; filename:string; importedAt:string; importedBy:string; rowCount:number; skippedDuplicates:number; status:'active'|'undone'; undoneAt?:string }
```
Steps: write vectors, e.g. `{"in":["2026-03-01",1234,"  LIDL  Berlin "],"out":"<hash>"}`. Create them with a first implementation that is reviewed by hand, then freeze them. Use the 53-bit **cyrb53** hash (pure JS, synchronous, identical in browser and Apps Script; hex of `date|cents|normalisedNote`). Do not use a 32-bit hash: at ~50k rows the collision chance would let dedupe silently skip legitimate rows. Add a test that 100k distinct generated inputs give no collisions. Both test suites load the same JSON. Decision: following spec §4.2 the hash covers date|cents|note only (not `type`), so a same-day, same-amount, same-note income/expense pair counts as a duplicate; accepted at two users. RED → implement in both → GREEN. Add a test that notes differing only by case or whitespace hash equal, while different amounts do not.
Commit: `feat: transaction model and cross-runtime dedupe hash with shared vectors`

### Task 2.2 – GAS transaction actions [US-1][US-4]
**Files:** `gas/transactions.js`, `gas/transactions.test.js`, `gas/Code.gs` (add `factories.transactions` and `shared:{txHash: Hash.txHash, mapping: Sheets, errors: Router.errors}`), `gas/handlers.js` (created in 1.3; `Handlers.build({repo, lock, shared:{txHash, mapping, errors}, factories:{transactions, categories, …}})` returns the `{action: handler}` map that `Code.gs` passes to `route`; `Code.gs` passes the real module globals as `factories` (tests pass fakes), so `handlers.js` references no other module; register the four transaction actions here; **every later GAS task that adds an action must add its line to `handlers.js`** and assert in its test that the action is registered, otherwise the call returns `UNKNOWN_ACTION`)
**Consumes:** the router (1.3), mapping (1.5) and hash (2.1). **Produces handlers:** `listTransactions({from,to})`, `addTransaction(tx)`, `updateTransaction({id,patch})`, `deleteTransaction({id})` (soft). They are written against an injected `repo` (`readColumns(tab, cols, pred?)`, `readRows(tab, rowIndices)`, `append(tab, objs)`, `updateRow(tab, rowIndex, obj)`, `findRowById(tab, id)`; no `readAll`) and `lock`, passed through a factory `makeTransactionHandlers({repo, lock, txHash, mapping}) -> {listTransactions, addTransaction, updateTransaction, deleteTransaction}` so they are testable (`mapping` = `Sheets`, used for amount ↔ cents conversion; typed failures are thrown with `shared.errors`). `handlers.js` calls each module's factory with the real `repo`/`lock` built in `Code.gs`.
**Idempotency under concurrency:** the cheap pre-check (id column only) may run outside the lock for speed, but the authoritative check (`id` for add; `batchId` for imports in 4.4) is **repeated inside the lock** immediately before the append, by re-reading only the id column (or the tail rows since the pre-check). Test: two concurrent `addTransaction` calls with the same `id` (simulated by a fake lock that interleaves them) append exactly one row.
Steps: tests:
- `addTransaction` ignores a client-supplied `createdBy`/`createdByName` and uses `ctx.user.email` and the Users-tab `displayName`.
- It rejects amount ≤ 0, a missing or unknown category id (an archived category is accepted), and a malformed date, with `VALIDATION`.
- It is idempotent on a repeated client `id` (the offline retry returns the existing row, no duplicate).
- `updateTransaction` sets `updatedBy`/`updatedAt` but never changes `createdBy`; only whitelisted fields are patchable (`date, type, amountCents, category, note, account`) and any other key (`id, createdBy, hash, deleted, source, importBatchId`) is rejected with `VALIDATION`; when `date`, `amountCents` or `note` changes the server **recomputes `hash`**.
- `deleteTransaction` sets `deleted=true` and the row stays.
- `listTransactions` excludes deleted rows and filters by the inclusive date range.
- Every write is wrapped in `lock.waitLock(30000)` and releases it in `finally`, including when the handler throws.
RED → implement → GREEN.
Manual: time `listTransactions` for one month on the 50k-row dummy sheet from 1.5 (target < 2 s) and record it in `docs/setup.md`.
Commit: `feat(gas): transaction CRUD with server-side attribution, idempotency, locking`

### Task 2.3 – GAS categories + settings actions
**Consumes:** the handler pattern and `handlers.js` (1.3, 2.2), `repo` (1.5).
**Files:** `gas/categories.js` (`makeCategoryHandlers`), `gas/settings.js` (`makeSettingsHandlers`), `gas/Code.gs` (add both factories), `gas/handlers.js` (register) + tests. Not [P]: it edits `handlers.js` from 2.2.
**Produces:** `listCategories()`, `saveCategory(cat)` (create/rename/reorder/archive; never hard-delete), `getSettings()`, `saveSettings(s)`. Owner-only fields: `currency`, `locale`, `weekStart`, `openingBalanceCents` (a member's attempt → `FORBIDDEN`). `saveSettings` takes a **patch**: only keys whose value differs from the stored value count as a change, so a member saving `importProfiles` alone succeeds (test it). `saveSettings` also accepts the `importProfiles` key (JSON string, used by 4.5); it is one column in the Settings tab (see 1.5 `HEADERS`).
Tests: archiving keeps existing transactions valid; a duplicate name within a type → `VALIDATION`; a member cannot change owner-only settings. RED → GREEN.
Commit: `feat(gas): categories and settings actions`

### Task 2.3b – GAS rules, imports-list, balance and user-management actions
**Files:** `gas/rules.js` (`makeRuleHandlers`), `gas/balance.js` (`makeBalanceHandlers`), `gas/users.js` (`makeUserHandlers`), `gas/imports.js` (`makeImportHandlers({repo, lock, shared})`, starting here with `listImports`; 4.4 adds the bulk actions), `gas/Code.gs` (add the four factories), `gas/handlers.js` (register) + tests. Not [P]: it edits `handlers.js`.
**Produces:** `listRules()`, `saveRule({id?, pattern, category, order, isRegex})`, `deleteRule({id})` (soft: sets `deleted=true`; `listRules` filters deleted rows); `listImports()` (includes `status`/`undoneAt`); `getBalanceBefore({date})` returns `{cents}` = `openingBalanceCents` + net of all non-deleted transactions dated before `date` (this feeds "Previous balance"). The Rules `order`/`isRegex` columns are defined in 1.5. **User management (owner only) is `saveUser({email, displayName, role, color, active})` in `gas/users.js` (`makeUserHandlers`): it adds or updates a Users row keyed by lower-cased email, so a newly added person passes the `FORBIDDEN` gate on their next call; it refuses to deactivate or demote the last active owner. A non-owner calling it gets `FORBIDDEN`.** The Users tab has no id column; rows are found with `readColumns` on `email`. `getBalanceBefore` uses `readColumns` (date, type, amount, deleted only) and converts each amount to integer cents before summing.
Tests: `getBalanceBefore` ignores deleted rows and includes the opening balance; `saveUser`: an owner adds a user who then passes the auth gate, a member gets `FORBIDDEN`, emails differing only by case are the same user, the last active owner cannot be deactivated or demoted, an invalid email → `VALIDATION`. RED → GREEN.
Commit: `feat(gas): rules, import history and balance-before actions`

### Task 2.4 – Web data layer: Query + persisted cache + offline queue [US-5]
**Consumes:** `createApiClient`/`ApiError` (1.6), `useAuth`/`AuthProvider`/`AppShell` (1.7), `Transaction` and the domain types (2.1), the GAS actions (2.2, 2.3, 2.3b).
**Files:** `web/src/data/queryClient.ts`, `web/src/data/offlineQueue.ts`, `web/src/data/offlineQueue.test.ts`, `web/src/data/useTransactions.ts`, `web/src/data/useTransactions.test.tsx`, `web/src/data/useReferenceData.ts`, `web/src/ui/SyncBadge.tsx`, `web/src/ui/DeadLetterList.tsx`, `web/src/app/AppShell.tsx`, `web/src/app/AppShell.test.tsx`, `web/src/auth/AuthProvider.tsx`, `web/src/main.tsx` (wiring; the 1.7 tests are updated) + tests
**Produces:**
```ts
export interface QueuedOp { opId:string; action:'addTransaction'|'updateTransaction'|'deleteTransaction'; payload:unknown; attempts:number;
  status:'pending'|'dead'|'stuck'; nextAttemptAt:number /* epoch ms, backoff = min(2^attempts * 1s, 5 min) */; lastError?:string }
export function createOfflineQueue(store: KeyValueStore, api: {call:Function}, opts?: { onAuthError?: (code:'UNAUTHENTICATED'|'FORBIDDEN') => void; now?: () => number }): {
  enqueue(op:Omit<QueuedOp,'attempts'|'status'|'nextAttemptAt'>): Promise<void>; flush(): Promise<{sent:number; failed:number}>; pendingCount(): Promise<number>;
  listDeadLetters(): Promise<QueuedOp[]>   // status 'dead' | 'stuck'
  retry(opId:string): Promise<void>        // back to 'pending', attempts reset, cascaded ops for the same id move back too
  discard(opId:string): Promise<void>
  clear(): Promise<void>                   // used on sign-out (1.7)
}
// useReferenceData.ts (consumed by 2.5, 2.10, 2.10b, 3.2, 4.2b, 4.5, 4.6)
export function useCategories(): UseQueryResult<Category[]>;  export function useSaveCategory(): UseMutationResult
export function useSettings(): UseQueryResult<Settings>;       export function useSaveSettings(): UseMutationResult   // invalidates useBalanceBefore
export function useRules(): UseQueryResult<Rule[]>;            export function useSaveRule(): UseMutationResult;  export function useDeleteRule(): UseMutationResult
export function useImports(): UseQueryResult<ImportBatch[]>
```
Wiring: `AuthProvider` (1.7) receives `{ clearLocalData(), pendingCount() }` as injected props and `useAuth` exposes `markExpired()`; `main.tsx` constructs the queue with `onAuthError: code => authErrorRef.current?.(code)` (the late-bound ref from 1.7; `AuthProvider` maps `UNAUTHENTICATED` → `markExpired()` and `FORBIDDEN` → `markForbidden()`). The `KeyValueStore` wrapper over `idb-keyval` is created here; 1.7 uses a minimal in-file IndexedDB store for the profile until `main.tsx` wires the shared one.
```ts
export interface KeyValueStore { get<T>(k:string):Promise<T|undefined>; set(k:string,v:unknown):Promise<void>; del(k:string):Promise<void> }  // thin wrapper over idb-keyval
export function useMonthTransactions(yyyyMm: string): UseQueryResult<Transaction[]>
export function useRangeTransactions(from: string, to: string): UseQueryResult<Transaction[]>   // year view, custom range, search; reuses cached months
export function useBalanceBefore(date: string): UseQueryResult<number>                            // cents; unwraps `.cents` from the `getBalanceBefore` response
export function useAddTransaction(): UseMutationResult       // optimistic; on a retryable/auth error (NETWORK, INTERNAL, UNAUTHENTICATED) the op is enqueued and the optimistic row stays; only permanent codes (VALIDATION, NOT_FOUND, UNKNOWN_ACTION, FORBIDDEN) fail and roll back (test each); a direct FORBIDDEN also calls `markForbidden`, whereas a queued FORBIDDEN pauses the queue (see the flush rules)
export function useUpdateTransaction(): UseMutationResult    // same rule
export function useDeleteTransaction(): UseMutationResult    // soft delete; same rule. Every mutation invalidates all `useBalanceBefore` queries
```
`QueuedOp.payload` is typed per action (`Transaction` | `{id; patch: Partial<Transaction>}` | `{id}`).
**Flush rules (tests required for each):**
- A single in-flight flush: `flush()` is guarded by a mutex, so the `online` and focus triggers firing together cannot double-send.
- `NETWORK` → stop the flush and keep all ops. `INTERNAL` (e.g. lock timeout) → retry with exponential backoff, incrementing `attempts`; never `dead`, but `stuck` after `MAX_ATTEMPTS` (below). While an op waits for its `nextAttemptAt`, later ops for **other** ids still flush and later ops for the **same** id wait (test it).
- `UNAUTHENTICATED` → pause the flush and set auth status `expired` (prompt re-sign-in); resume after sign-in. `FORBIDDEN` → pause and surface "not authorised". Neither is ever dead-lettered.
- `VALIDATION`, `NOT_FOUND`, `UNKNOWN_ACTION` → permanent: move to the dead-letter list (Retry/Discard in `DeadLetterList`, built here).
- **Poison-op cap:** `INTERNAL` retries up to `MAX_ATTEMPTS = 8` (exponential backoff); after that the op moves to a visible **stuck** state (shown in `DeadLetterList` with Retry/Discard) so it cannot stall the FIFO queue.
- **Cascade:** when ANY op for id X is dead-lettered or stuck, all later queued ops for the same id X are moved with it (after a failed add they would fail anyway; after a failed update they would otherwise apply out of order and be overwritten when the stuck op is retried); ops for other ids continue. Test each rule.
- Clearing the cache/queue on sign-out is done by `AuthProvider` (1.7) through `queryClient.clear()` and `queue.clear()`.
Steps: tests (fake-indexeddb):
- Ops survive a "reload", i.e. a new queue instance on the same store.
- `flush` preserves FIFO order.
- A `NETWORK` error stops the flush and keeps the op. A `VALIDATION` error drops it into a dead-letter list (never retried forever).
- `SyncBadge` shows "pending sync" with the pending count, plus a warning when any op is dead/stuck; `DeadLetterList` lists dead/stuck ops with Retry/Discard (opened from the badge). Both are tested here, so failed writes are visible from M2 on. `AppShell` (1.7) renders `SyncBadge` in its header on every tab and the badge opens `DeadLetterList`; test that the shell shows the badge when `pendingCount > 0`.
- The optimistic add shows in the month list immediately.
RED → implement (`idb-keyval`, `@tanstack/react-query-persist-client`) → GREEN. `flush` is triggered on the `online` event, on app focus, when auth status becomes `ready` after a re-sign-in, and by a timer set for the earliest `nextAttemptAt` of a backed-off op (test the last two).
Commit: `feat(web): persisted query cache and idempotent offline write queue`

### Task 2.5 – Input form (validation + submit) [US-1]
**Files:** `web/src/features/input/InputForm.tsx`, `InputForm.test.tsx`, `CategoryGrid.tsx`, `DateStepper.tsx`, `web/src/app/routes.tsx` (replace the Input stub)
**Consumes:** `useAddTransaction`, `useCategories` (2.4), `parseLocaleAmount` (1.2); **prerequisite: 2.10b** (`routes.tsx`, router). **Produces:** `<InputForm defaultDate?:string/>`.
Tests: the Expense|Income toggle swaps the category grid; the date has ‹ › arrows and shows the weekday; submit is disabled and shows an error for amount ≤ 0 or no category; a valid submit calls the mutation with the cents amount and `source:'manual'`; after submit the amount, note and category reset but **the date is kept**; the grid is 3 columns; the amount field has `inputMode="decimal"` and a € prefix; the date uses a native `type="date"` input; the Input route passes `?date=YYYY-MM-DD` as `defaultDate` (test with `MemoryRouter`). RED → implement → GREEN.
Commit: `feat(web): expense/income entry form with validation`

### Task 2.6 – Note autocomplete + category/amount suggestion
**Consumes:** `InputForm` (2.5), `useRangeTransactions` (2.4), `Transaction` (2.1).
(Not [P]: it edits `InputForm.tsx` from 2.5. `history` = the transactions of the currently cached months from `useRangeTransactions`; suggestions work offline from the cache only.)
**Files:** `web/src/features/input/useNoteSuggestions.ts`, `InputForm.tsx`, `InputForm.test.tsx` + test
**Produces:** `suggestFromNotes(history: Transaction[], prefix: string, type: 'expense'|'income'): {note:string; category:string; amountCents:number}[]` (most recent wins; case-insensitive prefix; only the given type; max 5). Wire it into `InputForm` (selecting a suggestion pre-fills the category and amount). Tests cover ordering, the limit and the type filter. RED → GREEN.
Commit: `feat(web): note autocomplete that suggests last category and amount`

### Task 2.7 – Toast with 5 s Undo
**Consumes:** `useDeleteTransaction` (2.4), `InputForm` (2.5).
**Files:** `web/src/ui/Toast.tsx`, `web/src/features/input/useUndo.ts`, `web/src/features/input/InputForm.tsx` (wire the toast + undo after a successful submit) + tests (fake timers)
Tests: Undo within 5 s calls `deleteTransaction` for that id; after 5 s the Undo action disappears; the toast has `role="status"`. RED → GREEN.
Commit: `feat(web): success toast with 5-second undo`

### Task 2.8 – Calendar aggregation (pure) [P]
**Files:** `web/src/domain/calendar.ts`, `calendar.test.ts`
**Consumes:** `Transaction` (2.1; start only after 2.1 is done).
**Produces:**
```ts
export function monthGrid(yyyyMm:string, weekStart:1): {date:string; inMonth:boolean}[][]   // Mon–Sun rows
export function dailyTotals(txs:Transaction[]): Map<string,{expense:number; income:number}>
export function periodSummary(txs:Transaction[], previousBalanceCents:number): {income:number; expense:number; total:number; previousBalance:number; balance:number}
```
`previousBalanceCents` comes from `useBalanceBefore(periodStart)` (2.4 / 2.3b), so per-month loading still yields a correct running balance.
Tests: Feb 2028 (leap) has the right weeks; deleted txs are excluded; `balance = previousBalance + income − expense`. RED → GREEN.
Commit: `feat(web): calendar grid, daily totals and balance computations`

### Task 2.9 – Calendar screen + day detail + edit/delete [US-1]
**Consumes:** `useMonthTransactions`, `useBalanceBefore`, `useUpdateTransaction`, `useDeleteTransaction` (2.4), the calendar functions (2.8), `InputForm` via the Input route (2.5); **prerequisite: 2.10b**.
**Files:** `web/src/features/calendar/CalendarScreen.tsx`, `DayDetail.tsx`, `EditTransactionSheet.tsx`, `SummaryBar.tsx`, `web/src/app/routes.tsx` (replace the Calendar stub) + tests
`SummaryBar` (spec §4.3) shows Income, Expense, Total, Previous balance, Balance from `periodSummary(txs, useBalanceBefore(periodStart).data)`. Test: it renders those five values from a fixture and updates when a transaction is added, and when `saveSettings` changes the opening balance (so Previous balance changes).
Tests: today is highlighted and not by colour alone (`aria-current="date"`); expense is red and income blue with a +/− sign or label; a tap on a day lists its transactions with the day total; tapping an item opens edit; delete asks for confirmation and soft-deletes; "+" opens the Input form pre-set to that date; month prev/next works; the header has a Search link to the Search sub-route (5.3 replaces the stub). An added transaction shows on its date `[US-1]`. RED → GREEN.
Commit: `feat(web): calendar screen with day detail, edit and delete`

### Task 2.10 – Category management screen
(Not [P]: it edits `CategoryGrid.tsx` from 2.5 and the routes from 2.10b, so do 2.10b first.) **Consumes:** `useCategories`, `useSaveCategory` (2.4).
**Files:** `web/src/features/input/CategoryGrid.tsx` (Edit tile), `web/src/features/settings/CategoryManager.tsx`, `web/src/app/routes.tsx` (replace the Categories stub) + test (reached via the Input grid "Edit" tile and Other)
Tests: add, rename, reorder and archive; an archived category is hidden from the grid but still renders in history. RED → GREEN.
Commit: `feat(web): category management`

### Task 2.10b – Other tab menu, routing and Settings screen (execute immediately after 2.4, before 2.5)
**Consumes:** `useSettings`, `useSaveSettings` (2.4), `useAuth` (1.7), `parseLocaleAmount` (1.2).
`routes.tsx` mounts all five tabs and their sub-routes with stubs: Input accepts `?date=YYYY-MM-DD` (used by the calendar "+"), Calendar has a Search sub-route, Report and Budget have stub screens. Later screen tasks replace their stub (see Conventions).
**Files:** `web/src/features/settings/OtherMenu.tsx`, `SettingsScreen.tsx`, `web/src/app/routes.tsx` + tests
The Other tab lists Import, Categories, Rules, Settings, Users (owner only; hidden for members), Export (§4.6; the spec's Recurring entry is dropped) and routes to each (screens that are not built yet render a "coming soon" stub that later tasks replace). `SettingsScreen` edits `openingBalanceCents` (de-DE input via `parseLocaleAmount`) and displays currency, locale and week start read-only (`monthGrid` supports Monday only, per Global Constraints); `openingBalanceCents`, currency and locale are owner-only; it saves through `saveSettings` (owner-only fields enforced server-side in 2.3) and invalidates `useBalanceBefore`.
Tests: every menu entry navigates; saving the opening balance calls `saveSettings` and invalidates `useBalanceBefore` (the visible Previous-balance change is asserted in 2.9); a member sees owner-only fields disabled.
Commit: `feat(web): Other menu, routing and settings screen`

### Task 2.10c – Users screen (owner only)
**Consumes:** `listUsers` built-in (1.3), `saveUser` (2.3b), `useAuth` (1.7), `routes.tsx` (2.10b).
**Files:** `web/src/features/settings/UsersScreen.tsx`, `web/src/data/useReferenceData.ts` (add `useUsers()` and `useSaveUser()`; saving invalidates the users query), `web/src/app/routes.tsx` (replace the Users stub) + tests
The owner sees every user (name, email, role, active) and can add a user by name and email (and colour) or deactivate/reactivate one. The email is validated and lower-cased. A member never sees the menu entry, and opening the route shows "not authorised". After the owner adds the partner, the partner signs in with that Google account and passes the gate; a person who was added after they already saw "not authorised" signs in again.
Tests: the owner adds a user and the list shows them; an invalid or duplicate email is rejected in the form; deactivate/reactivate; a member does not see the entry and the route is blocked; the "last owner" error from the server is shown. RED → GREEN.
Commit: `feat(web): owner-only users screen`

### Task 2.11 – Member attribution + filter [US-1] [US-5] [CHECKPOINT]
**Files:** `web/src/ui/MemberChip.tsx` (colour and name from `useUsers()`, added in 2.10c), `web/src/domain/memberFilter.ts`, `web/src/ui/MemberFilterBar.tsx` (the Everyone/Me/Partner selector reused by 3.2, 3.3 and 5.3), `web/src/features/calendar/CalendarScreen.tsx`, `DayDetail.tsx`, `SummaryBar.tsx` (apply the filter), tests.
**Produces:** `type MemberFilter='everyone'|'me'|'partner'; filterByMember(txs, filter, meEmail): Transaction[]`. The chip shows a colour dot **and the initial or name** (not colour only).
Tests: `partner` means `createdBy !== meEmail`, `me` means `createdBy === meEmail`; the filter matches on `createdBy` email. `MemberFilterBar` switches the filter. Component test: the chip text is present. Apply the filter to the calendar month totals and day list. **Rule:** Previous balance and Balance are family-wide (server-computed in 2.3b), so when the filter is not `everyone` the `SummaryBar` (2.9) and the monthly report (3.2) show only Income, Expense and Total and hide Previous balance/Balance (test it); Reports (3.2/3.3) and Search (5.3) reuse it.
Commit: `feat(web): member attribution chips and Everyone/Me/Partner filter`
**CHECKPOINT:** manual `[US-1]` check on the deployed site: add an expense on a phone and confirm that it is in the Sheet in ≤ 3 s and on the calendar. Verify offline `[US-5]`: airplane mode → add → "pending sync" → reconnect → row appears. Push.

---

# M3 – Reports

### Task 3.1 – Report aggregation (pure) [US-3]
**Files:** `web/src/domain/reports.ts`, `reports.test.ts`
**Produces:**
```ts
export interface CategoryShare { category:string; totalCents:number; percent:number }
export function byCategory(txs:Transaction[], type:'expense'|'income'): CategoryShare[]   // sorted desc; percents sum to 100 using largest-remainder
export function monthlySeries(txs:Transaction[], year:number): {month:number; income:number; expense:number}[]  // 12 entries
export function categoryByMonth(txs:Transaction[], year:number, type:'expense'|'income'): Map<string, number[]>   // key = category id; 12 values
export function memberSplit(txs:Transaction[], type:'expense'|'income', category?:string): Map<string,number>   // key = member email; `category` is an id
// CategoryShare.category is a category id (the UI maps it to the display name)
```
Tests (these are the core of `[US-3]`): a property-style test with generated transactions asserts that `Σ monthlySeries(y).expense === total expense of the year` and `Σ categoryByMonth(y,type) rows === Σ byCategory(…,type)` for both types; a fixture of 1000 random cents amounts proves there is no drift; percentages sum to exactly 100; an empty period gives `[]` with no NaN. RED → GREEN.
Commit: `feat(web): report aggregations with exact-sum guarantees`

### Task 3.2 – Monthly report screen
**Consumes:** `byCategory`, `memberSplit` (3.1), `useMonthTransactions`, `useBalanceBefore` (2.4), `filterByMember` and `MemberFilterBar` (2.11).
**Files:** `web/src/features/reports/MonthlyReport.tsx`, `DonutChart.tsx`, `CategoryList.tsx`, `web/src/app/routes.tsx` (replace the Report stub) + tests
Header cards (Expense, Income, Net, Previous balance via `useBalanceBefore`, Balance) plus an optional per-member monthly totals card (§4.5a); the Everyone/Me/Partner filter (`filterByMember`) applies to every card and chart (Previous balance/Balance are hidden unless the filter is Everyone, see 2.11); Expense/Income tabs; Recharts donut (with a text legend and list so the meaning is not colour-only); the list is sorted with its % share. Tests assert the card values from a fixture, that Previous balance/Balance are hidden when the member filter is not Everyone, tab switching and the list order. Recharts is mocked at the component boundary in tests.
Commit: `feat(web): monthly report with donut and category list`

### Task 3.3 – Drill-down + member split
**Consumes:** `memberSplit` (3.1), `filterByMember` (2.11), the category list from 3.2.
**Files:** `web/src/features/reports/CategoryDrillDown.tsx`, `MonthlyReport.tsx` (link from the category list; created in 3.2, so not [P]) + test
Tapping a category lists its transactions; the member filter applies; "split by member" uses `memberSplit`. Tests: tapping a category shows exactly its transactions; the member split sums to the category total. RED → GREEN.
Commit: `feat(web): category drill-down and per-member split`

### Task 3.4 – Annual report [US-3] [CHECKPOINT]
**Consumes:** `monthlySeries`, `categoryByMonth`, `byCategory` (3.1), `MonthlyReport` pieces (3.2), `useRangeTransactions` (2.4).
**Files:** `web/src/features/reports/AnnualReport.tsx`, `MonthlyBars.tsx`, `CategoryMonthTable.tsx`, `ReportFilters.tsx`, `ReportScreen.tsx` (hosts the Monthly/Annual switch and is what the Report route mounts), `web/src/app/routes.tsx` + tests
A Monthly/Annual switch on the Report tab (spec §4.4; the `MemberFilterBar` from 2.11 applies to both views), with the annual view reusing the donut and category list from 3.2, an income-vs-expense bar chart, the category × month table, a monthly trend line for the selected category, year navigation, and a custom date range plus a category filter (`ReportFilters.tsx`, used by the annual view only). The table's row and column totals are rendered from the same pure functions.
Test: the displayed annual total equals the sum of the 12 monthly report totals. Manual `[US-3]`: compare the annual total with `=SUM(FILTER(amount, type="expense", deleted=FALSE, date>=start, date<=end))` (dates are stored as ISO text, which compares correctly as strings in `FILTER`, whereas `SUMIFS` criteria may not match text cells; if it errors, use `QUERY`) in the real Sheet (a plain `SUM` would wrongly include soft-deleted rows).
Commit: `feat(web): annual report with bars, category×month table, filters`
**CHECKPOINT:** push.

---

# M4 – Import

### Task 4.1 – CSV parsing + format detection (pure) [P]
**Files:** `web/src/features/import/csv.ts`, `csv.test.ts`, `web/src/features/import/types.ts` (`RawRow` only; `Rule` is in `domain/types.ts`, task 2.1)
**Produces:**
```ts
// types.ts (shared by 4.1, 4.3, 4.7)
export interface RawRow { date:string /* YYYY-MM-DD */; note:string; signedCents:number }
// (Rule is defined in web/src/domain/types.ts by task 2.1)
// csv.ts
export interface ColumnMapping { date:number; note:number; amount?:number; debit?:number; credit?:number; dateFormat:string; decimal:','|'.'}
export function parseCsv(text:string): {headers:string[]; rows:string[][]; delimiter:string}      // PapaParse, detects ; or ,
export function detectMapping(headers:string[], rows:string[][]): Partial<ColumnMapping>
export function toRawRows(rows:string[][], m:ColumnMapping): {rows: RawRow[]; errors: {rowIndex:number; reason:string}[]}  // amounts parsed with `parseAmount(s, m.decimal)` from 1.2; RawRow = {date:'YYYY-MM-DD'; note:string; signedCents:number}; unparseable rows go to `errors`, never dropped silently
```
Tests: `dd.MM.yyyy` + `1.234,56` fixtures, a `;` delimiter, quoted notes containing the delimiter, separate debit/credit columns, a BOM, invalid rows reported with their row index and never silently dropped. RED → GREEN.
Commit: `feat(web): CSV statement parsing with locale/format detection`

### Task 4.2 – Rules engine (pure) [P]
**Files:** `web/src/domain/rules.ts` + test
**Consumes:** `Rule` (2.1, `domain/types.ts`). **Produces:** `applyRules(note:string, rules:Rule[]): string|null` (returns a category id). The first match wins in `order`, case-insensitive text. A regex is allowed only when it is flagged `isRegex`, and an invalid regex is skipped, not thrown. Tests: "LIDL" → Groceries; no match → null; a bad regex does not crash. RED → GREEN.
Commit: `feat(web): auto-categorisation rules engine`

### Task 4.2b – Rules screen (CRUD)
**Consumes:** `useRules`, `useSaveRule`, `useDeleteRule` (2.4), `Rule` (2.1).
**Files:** `web/src/features/settings/RulesScreen.tsx`, `web/src/app/routes.tsx` + test (replaces the 2.10b stub)
Lists rules via `listRules` (2.3b), add/edit/delete via `saveRule`/`deleteRule`, reorder (`order`), regex toggle with live validation of the pattern (`isUsableRule` from 4.2; lookarounds and backreferences are not supported). Saved rules that fail it are marked so the user can correct them. Tests: add a rule and see it listed; an invalid regex is rejected in the form; reordering changes `order`.
Commit: `feat(web): rules management screen`

### Task 4.3 – Import preparation: dedupe + sign handling [US-2]
**Files:** `web/src/features/import/prepare.ts`, `prepare.test.ts`
**Consumes:** 2.1 `txHash`, 4.1 `RawRow`, 4.2 `applyRules`. **Produces:**
```ts
export interface PreviewRow { key:string; date:string; note:string; amountCents:number; type:'expense'|'income'; category:string|null; hash:string; duplicate:boolean; possibleRepeat:boolean /* in-file repeat of an earlier row */; excluded:boolean }
export function prepareImport(raw:RawRow[], existing:Transaction[], rules:Rule[], opts:{negativeIsExpense:boolean; categories:Category[]}): PreviewRow[]   // a rule applies only if its category has the row's type, which the server requires
```
`existing` is **not** the cached current month: the caller (wizard, 4.5) loads it with `useRangeTransactions(min(raw dates), max(raw dates))` so the preview's duplicate count matches the server's `skipped`. `existing` must contain only non-deleted transactions, so re-importing the same statement after an undo adds all rows again (test this). Tests: **fixture of 120 rows, 10 of which already exist → 10 `duplicate:true`, 110 non-duplicate** `[US-2]`; duplicates default to `excluded:true`; the negative amount is an expense and the positive amount is income, and `negativeIsExpense:false` inverts that; unmatched rows get `category:null` ("Uncategorised"); two identical rows *within the file* are both kept but the second gets `possibleRepeat:true` with `duplicate:false`, `excluded:false`, so it is sent and added (test it). Decision: only dedupe against existing data, and flag in-file repeats rather than drop them, since two identical coffees can be legitimate. RED → GREEN.
Commit: `feat(web): import preparation with dedupe, rules and sign handling`

### Task 4.4 – GAS bulk add + undo + import history [US-2][US-4]
**Files:** `gas/imports.js` (extends `makeImportHandlers({repo, lock, shared})` from 2.3b), `gas/imports.test.js`, `gas/Code.gs` (no new factory; confirm `makeImportHandlers` is wired), `gas/handlers.js` (register `bulkAddTransactions`, `undoImport`; a registration test)
**Produces:** `bulkAddTransactions({batchId, filename, rows})` (row = `{date, note, amountCents, type, category /* id */, force?}`; the client reuses the same `batchId` for every retry of one confirm) returns `{batchId, added, skipped}`. **Duplicate contract:** each row may carry `force?:boolean`. A row whose hash matches an existing non-deleted row is skipped (counted in `skipped`) unless `force:true` (the user explicitly re-included a flagged duplicate). The client (4.6) always sends every `duplicate:true` row (`force:false`, or `force:true` if the user re-included it) plus every non-duplicate row that is not user-excluded; user-excluded non-duplicates are not sent. The server's `skipped` therefore counts exactly the duplicates (10 in the US-2 fixture). **Category validation applies only to rows that will actually be appended**; a duplicate skipped by the server may have a null category. **The client generates `batchId` (UUID) in the confirm step (4.6) and sends it**; a retry with the same `batchId` returns the original result and writes nothing. The server recomputes each hash, skips hashes of existing **non-deleted** rows (compared against the pre-batch state only, so identical rows inside one file are all kept, consistent with 4.3; soft-deleted rows never block a re-import), writes all rows in **one** `append` under one lock, and writes an Imports row (`importedBy` from the token; `rowCount = added` and `skippedDuplicates = skipped`, which is what a retry with the same `batchId` returns; appended rows get `source:'import'` and `importBatchId`). `undoImport({batchId})` soft-deletes exactly the rows with that `importBatchId`, sets the Imports row `status='undone'` and `undoneAt`, and returns `{removed}`; it is **idempotent** (a second call returns `{removed:0}`). The Imports row is created with `status='active'`.
Tests: 120 rows with 10 existing → `added 110, skipped 10`, then `undoImport` → `removed 110`, and the 10 pre-existing rows stay un-deleted `[US-2]`; re-running the same import after the undo adds 110 again; a second `undoImport` returns `removed 0`; a file with 2 identical rows adds both; the append is a single batched call; a member who is not the importer may undo; an unknown `batchId` → `NOT_FOUND`; a repeated `bulkAdd` with the same client batch id is idempotent; a duplicate row with `force:true` is added; an appended row with a null category → `VALIDATION` (the client blocks this, see 4.6), but an uncategorised row skipped as a duplicate does not fail the batch. RED → GREEN.
Commit: `feat(gas): bulk import with server-side dedupe and batch undo`

### Task 4.5 – Import wizard UI: upload → mapping → preview
**Consumes:** `parseCsv`, `detectMapping`, `toRawRows` (4.1), `applyRules` (4.2), `prepareImport` (4.3), `useRules`, `useSettings`, `useSaveSettings` (2.4), `useRangeTransactions` (2.4).
**Files:** `web/src/features/import/ImportWizard.tsx`, `MappingStep.tsx`, `PreviewTable.tsx`, `web/src/app/routes.tsx` (replace the Import stub) + tests
Steps: file upload (CSV), mapping with a "remember for this bank" profile stored in the Settings sheet via `saveSettings`, a preview table with edit-in-place, row exclude, a bulk category assign, and a duplicate badge, plus a "negative = expense" toggle in `MappingStep` (spec §4.2 step 8) that re-runs `prepareImport`; editing a row's date, note or amount in place also re-runs `prepareImport` for that row so its `duplicate`/`possibleRepeat` flags stay correct (test it). Bank mapping profiles are stored as a JSON string under a `importProfiles` key in the Settings tab (`saveSettings` has accepted the key since 2.3). The mapping step lists the `errors` from `toRawRows` (row index and reason); the user must acknowledge them before continuing without those rows. It shows the importer name. Tests: the mapping is pre-filled by `detectMapping`; excluding a row removes it from the confirm count; bulk assign updates the selected rows.
Commit: `feat(web): import wizard (upload, mapping, preview)`

### Task 4.6 – Confirm, summary, history, undo [US-2] [CHECKPOINT]
**Consumes:** `PreviewRow`/`prepareImport` (4.3), `bulkAddTransactions`/`undoImport` (4.4), `useImports` (2.4), the wizard (4.5).
**Files:** `web/src/features/import/ConfirmStep.tsx`, `ImportHistory.tsx`, `ImportWizard.tsx` (adds the confirm step), `web/src/data/useImportActions.ts` (`useBulkAddTransactions`, `useUndoImport`; both invalidate the month-transaction, `useBalanceBefore` and `useImports` queries, and a test asserts it, otherwise imported rows would not show on the calendar), `web/src/app/routes.tsx` (History route) + tests
**Confirm rules:** (a) Confirm is disabled, with an inline message, while any non-excluded row still has `category:null` ("Uncategorised" is a prompt to assign one, not a stored category; 4.5's bulk assign resolves it); test it. (b) The request contains all `duplicate:true` rows (`force:false`, or `force:true` if the user cleared `excluded`) plus all non-duplicate rows with `excluded:false`; non-duplicate rows the user excluded are not sent. The summary shows `added = server.added` and `skipped = server.skipped + count(excluded && !duplicate)`. A test builds `PreviewRow[]` with `prepareImport` from the 120-row fixture, asserts that the request has 120 rows, and, using a faithful fake server, that the summary is 110 added / 10 skipped. A null-category duplicate with `force:false` does not block Confirm. **Import requires a connection:** while offline, Confirm is disabled with "Import needs a connection" (test it; bulk imports are not queued). Confirm generates a `batchId` (UUID) and calls `bulkAddTransactions`; History uses `listImports` and shows a `MemberChip` for the importer; the summary shows "added / skipped"; History lists the batches (file, date, importer, counts) with an Undo button (confirm dialog). Tests: the request-composition test above, the Confirm-disabled test, and History/Undo with a mocked API. RED → GREEN. Manual `[US-2]` check with a real or synthetic statement.
Commit: `feat(web): import confirm, summary, history and undo`
**CHECKPOINT:** push. CSV import is complete.

### Task 4.7 – PDF text extraction + bank profile interface
**Files:** `web/src/features/import/pdf/extract.ts`, `profile.ts` + tests
**Produces:**
```ts
export interface BankProfile { id:string; name:string; matches(text:string): boolean; parse(text:string): RawRow[] }
export class ImportError extends Error { code:'UNSUPPORTED_PDF'|'NO_TEXT_LAYER' }   // extractPdfText throws NO_TEXT_LAYER; parseWithProfiles throws UNSUPPORTED_PDF
export async function extractPdfText(file: ArrayBuffer): Promise<string>   // pdfjs-dist, worker bundled locally
export function parseWithProfiles(text:string, profiles:BankProfile[]): {rows:RawRow[]; profileId:string} // throws ImportError('UNSUPPORTED_PDF')
```
Tests use a stub profile and a text fixture. An unparseable PDF yields a clear error that says "use CSV"; a scanned/image PDF (no text) yields `NO_TEXT_LAYER` (OCR is out of scope). RED → GREEN.
Commit: `feat(web): PDF text extraction and bank-profile plug-in interface`

### Task 4.8 – Wire PDF into wizard
**Files:** `web/src/features/import/ImportWizard.tsx`, `ImportWizard.pdf.test.tsx`
**Consumes:** `extractPdfText`, `parseWithProfiles` (4.7) and the wizard from 4.5. Steps: write the failing test, run it (RED), implement, run it (GREEN). Add PDF to the file picker; route to the same preview step; show the error and the CSV fallback. Test: the unsupported PDF shows the message and does not crash the wizard.
Commit: `feat(web): PDF import path with CSV fallback`

### Task 4.9 – First real bank profile
[NEEDS CLARIFICATION: Which bank(s), and redacted sample CSV/PDF statements? Blocked until supplied (spec §10 open item 1). Do not guess formats.]
When supplied: add the fixture under `web/src/features/import/pdf/__fixtures__/`, write the failing profile test from it, implement `BankProfile`, GREEN, commit `feat(web): <bank> statement profile`.

---

# M5 – Extras

### Task 5.1 – Budgets (GAS + UI)
**Consumes:** `Budget` (2.1), `useMonthTransactions`, `useCategories` (2.4), the handler pattern (2.2).
**Files:** `gas/budgets.js` (`makeBudgetHandlers`), `gas/Code.gs` (add the factory), `gas/handlers.js` (register `getBudgets`, `saveBudget`; registration test) + test; `web/src/data/useBudgets.ts` (`useBudgets`, `useSaveBudget`), `web/src/app/routes.tsx` (replace the stub) + test; `web/src/domain/budget.ts` + test; `web/src/features/budget/BudgetScreen.tsx` + test
**Produces:** `getBudgets()`, `saveBudget({category, month|'default', amountCents})` (upserted by `(category, month)` through `readColumns` with a predicate, because the Budgets tab has no id column); `budgetProgress(txs, budgets, yyyyMm): {category; spentCents; budgetCents; ratio; over:boolean}[]` (a month-specific budget overrides `default`).
Steps: tests first (RED), then implement (GREEN). Tests: the override rule; `over` when spent > budget; a progress bar with a text "over by €x" (not colour-only). Commit: `feat: category budgets with progress and over-budget warning`

### Task 5.2 – (removed)
Recurring transactions and auto-generation are out of scope by user decision: every transaction comes from manual entry or a statement import. The number is kept so later task references stay stable.

### Task 5.3 – Search
(Steps: failing test (RED), implement (GREEN). Also edits `routes.tsx` to replace the Search stub, hence not [P].)
**Consumes:** `useRangeTransactions` (2.4), `filterByMember` (2.11).
**Files:** `web/src/domain/search.ts` + test; `web/src/features/calendar/SearchScreen.tsx`, `web/src/app/routes.tsx` (replace the Search stub) + test (reached from the Calendar header; uses `useRangeTransactions`; the Everyone/Me/Partner filter applies via `filterByMember`)
`searchTransactions(txs, {text?, dateFrom?, dateTo?, minCents?, maxCents?, category?, member?})`: AND semantics, case-insensitive, deleted excluded. The screen's default range for a text-only search is the last 12 months, with an explicit "All time" option. Commit: `feat(web): transaction search`

### Task 5.4 – Export (CSV of all data, report CSV/image/PDF)
**Consumes:** `parseCsv` (4.1), `CategoryShare` (3.1), `useCategories` (2.4).
**Files:** `web/src/features/settings/exportCsv.ts`, `exportReport.ts` + tests; `web/src/features/settings/ExportScreen.tsx` (the full-data export loads all non-deleted transactions with `useRangeTransactions('0000-01-01','9999-12-31')` behind an explicit export action) and `web/src/app/routes.tsx` (replace the Export stub); an Export button in `MonthlyReport.tsx` and `AnnualReport.tsx`
`toCsv(txs, categories: Category[]): string` (de-DE-friendly `;` delimiter, UTF-8 BOM, escaped quotes; writes category **names** plus a `categoryId` column; round-trips through `parseCsv` from 4.1). Also `reportToCsv(rows: CategoryShare[], categories: Category[]): string` (tested; names, not ids). The report image/PDF export reuses the chart's SVG → canvas → `jsPDF` (loaded with a dynamic `import()`). Tests (RED → GREEN): category names (not ids) appear in both CSVs; `exportReport(…,'png')` yields a PNG blob (canvas mocked); the CSV round-trip; the `reportToCsv` output; `exportReport` calls the dynamically imported `jsPDF` (mocked) with the chart canvas. Commit: `feat(web): CSV export and report image/PDF export`

### Task 5.5 – Dark mode + a11y pass (run after 5.1–5.4, since it tests every screen)
**Files:** `web/src/ui/theme.ts` (system preference + manual override toggling the `.dark` class), `web/src/features/settings/SettingsScreen.tsx` (the override toggle), `web/src/index.css` (finalise the `.dark` token values from 1.1 step 7; no per-screen edits are needed because every component uses tokens), a11y tests
Tests first (RED), then implement (GREEN). Follow the system preference with a manual override. Add `vitest-axe` checks (add `vitest-axe` to the dev dependencies) on each main screen (labels, contrast tokens, 44 px targets via class assertions). Commit: `feat(web): dark mode and accessibility checks`

### Task 5.6 – Offline polish + perf budget [US-5] [CHECKPOINT]
**Files:** `web/vite.config.ts` (Workbox precache), `docs/setup.md`
(The sync badge and dead-letter list were built in 2.4.) Verify that cached months stay viewable offline. Verify the first load on throttled 4G with Lighthouse (< 3 s), and record the number in `docs/setup.md`. Confirm `pdfjs-dist`, Recharts and `jspdf` are split into lazy chunks (inspect the build output; fail the task if the initial JS exceeds ~250 KB gzipped), and that the lazy chunks are in the Workbox precache so reports/import still open offline.
Verify `[US-5]` on a device, **including a cold start**: force-close the installed PWA, enable airplane mode, reopen (it must show the app with cached months, not a sign-in wall), view a cached month, queue two entries, reconnect and confirm that both sync once (no duplicates).
Commit: `chore: offline and performance verification, precache lazy chunks`
**CHECKPOINT:** final push; tag `v1.0.0`.

---

## Done when
All `[US-1..5]` verified as described at their tasks, `npm --prefix web test -- --run` and `npm --prefix gas test -- --run` are green, the deploy workflow is green on `main`, and the open item in 4.9 has either been resolved or explicitly deferred by the user.
