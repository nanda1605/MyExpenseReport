# Expense Tracker – Product & Technical Specification (v0.1)

## 1. Overview
A personal, mobile-first web app (installable PWA) to record income/expenses, import bank statements, and view calendar and category reports. Data lives in **your own Google Sheet**; the UI is a static site on **GitHub Pages** (free). Shared **family** use (you and your partner) on one common Sheet; every entry records who created it.

**Goals:** fast entry on phone (<10 s per expense), zero cost, no ads, you own the data.
**Non-goals (v1):** multi-tenant SaaS (one shared family Sheet only), bank API sync, native apps.

## 2. Architecture (Decision: LOCKED)

**Locked stack:** React + TypeScript + Vite + Recharts (PWA) on GitHub Pages, Google Apps Script API, Google Sheets, Google Sign-In. Chosen for long-term maintainability and rich interactive charts.

**Cost: €0.** All components are free for personal use (open-source libraries, GitHub Pages and Actions on a public repo, Google Sheets/Apps Script/Sign-In on a personal Google account, `github.io` HTTPS domain). Only optional extra: custom domain (~€10–15/year). Keep the repo public (code only, no data; the Sheet stays private).

Alternatives considered and rejected: vanilla HTML/JS single-file (simpler, but harder to grow and weaker charts), direct browser-to-Sheets API (broader OAuth scopes), Flutter/Svelte.

```
Phone (PWA, GitHub Pages)  ──HTTPS/JSON──►  Google Apps Script Web App  ──►  Google Sheet
   React + Vite + TS                         (API, auth check, validation)     (database)
   Google Sign-In (ID token)
```

| Layer | Choice | Why |
|---|---|---|
| Frontend | **React + TypeScript + Vite**, Tailwind CSS, installable PWA (service worker, manifest) | Mobile-first, huge ecosystem, deploys as static files to GitHub Pages |
| Charts | Recharts (or Chart.js) | Donut/bar/line charts |
| State/data | TanStack Query + IndexedDB cache | Offline reads, queued writes |
| Backend | **Google Apps Script** bound to the Sheet, deployed as Web App | Free; keeps Sheet private; no secrets in the static site |
| Auth | Google Sign-In (ID token) sent with each request; Apps Script verifies token and checks email allow-list | Only you can read/write |
| Hosting | GitHub Pages + GitHub Actions (build & deploy on push) | Free |
| PDF/CSV parsing | Browser-side: PapaParse (CSV), pdf.js (PDF text) | Statement never leaves your device except parsed rows |

Alternatives considered: calling the Sheets API directly from the browser with OAuth (no Apps Script, but needs OAuth consent setup and broader scopes); Flutter/Svelte frontends (fine, but React has the best PWA/chart tooling). Recommendation stays as above.

## 3. Data Model (Google Sheet tabs)

**Transactions**
| Column | Type | Notes |
|---|---|---|
| id | string (UUID) | primary key |
| date | YYYY-MM-DD | |
| type | `expense` \| `income` | |
| amount | number | positive; sign derived from type |
| category | string | must exist in Categories |
| note | string | merchant/description |
| account | string | optional (Cash, Bank, Card) |
| source | `manual` \| `import` | |
| createdBy | string (email) | who added/imported it (from verified Google token) |
| createdByName | string | display name, e.g. "Partner 1" / "Partner 2" |
| updatedBy | string (email) | last editor |
| importBatchId | string | links to Imports |
| hash | string | date+amount+note normalised, for dedupe |
| createdAt / updatedAt | ISO datetime | |
| deleted | boolean | soft delete |

**Categories**: id, name, type (expense/income), icon, color, order, archived
(Seed from your screenshots – Expense: Food, Groceries, Clothes, Cosmetic, Sports, Medical, Education, Electric bill, Transportation, Mobile Partner 1, Rent, Mobile Partner 2, Car fuel, Broadband, Bank Charges, EMI, Repairs…; Income: Salary, Pocket money, Bonus, Side job, Investment, Extra, Refund.)

**Budgets**: category, month (or `default`), amount
**Recurring**: id, type, amount, category, note, frequency (monthly/weekly), dayOfMonth, startDate, endDate, lastGenerated
**Rules**: pattern (text/regex on note), category — for auto-categorising imports
**Imports**: batchId, filename, importedAt, importedBy (email), rowCount, skippedDuplicates
**Users**: email, displayName, role (`owner` \| `member`), color, active — the allow-list for access
**Settings**: currency (EUR), locale (de-DE number format `1.234,56`), week start (Mon), opening balance (allowed users live in the Users tab)

## 4. Functional Requirements

### 4.1 Add Entry (Input tab) — modelled on screenshots 1–2
- Segmented toggle **Expense | Income**.
- **Date** with ‹ › day arrows and native date picker; default today; shows weekday.
- **Note** (free text, with autocomplete from past notes; picking a past note suggests its last category/amount).
- **Amount** (numeric keypad, 2 decimals, € prefix).
- **Category**: icon grid (3 columns), single select, scrollable; **Edit** tile to add/rename/reorder/archive categories.
- **Submit** button; success toast, form resets but keeps date; "Undo" for 5 s.
- Validation: amount > 0, category required, date valid.
- Offline: entries queued locally and synced when online (status badge "pending sync").

### 4.2 Monthly Bulk Import (bank statement)
1. Upload **CSV or PDF** statement.
2. App parses all rows → shows **preview table** (date, note, amount, type, suggested category) with edit-in-place, row exclude, and bulk category assign.
3. Column mapping step for CSV (remember mapping per bank profile); date/decimal format auto-detect (dd.MM.yyyy, `1.234,56`).
4. PDF: text extraction with pdf.js + per-bank parser profiles (start with your bank(s)); unparseable PDFs show clear error and fall back to CSV. Scanned/image PDFs (OCR) out of scope v1.
5. Auto-categorise using **Rules** (e.g. "LIDL" → Groceries); unknown rows flagged "Uncategorised".
6. **Duplicate detection** via hash against existing transactions; duplicates shown and skipped by default.
7. Confirm → written in one batch to the sheet; summary (added / skipped); batch can be **undone** (delete by importBatchId).
8. Negative amount = expense, positive = income (configurable).

### 4.3 Calendar — modelled on screenshot 3
- Month grid (Mon–Sun); each day shows daily expense (red) and income (blue) totals; month/year prev-next navigation; today highlighted.
- Summary bar: **Income, Expense, Total**, plus **Previous balance** and **Balance** (running).
- Tap a day → list of that day's transactions (icon, category, note, amount) with day total; tap item → edit/delete; "+" to add on that date.
- Search (note/category/amount/date range).

### 4.4 Reports — modelled on screenshots 4–5
- **Monthly** and **Annual** tabs with period navigation.
- Header cards: Expense, Income, Net, Previous balance, Balance (monthly).
- **Donut chart** by category with Expense/Income tabs; list below with icon, amount, % share, sorted by amount.
- Tap category → drill-down listing its transactions (and monthly trend for annual view).
- Annual extras: monthly bar chart (income vs expense), category × month table.
- Custom date range and category filter.
- Export report as image/PDF and CSV.

### 4.5 Additional Features (suggested)
| Priority | Feature |
|---|---|
| v1 | Edit/delete transactions; category management; search; CSV export of all data |
| v1 | **Budgets** per category/month with progress bars and over-budget warning (the "Budget" tab in your sample) |
| v1 | **Recurring transactions** (rent, EMI, broadband, mobile) auto-generated monthly with confirm |
| v1 | Dark mode, EUR/locale formatting, PWA install + offline |
| v2 | Month-over-month comparison and trend line; top merchants |
| v2 | Multiple accounts (Cash/Bank/Card) and transfers; per-account balance |
| v2 | Tags and receipt photo attachment (stored in Drive folder) |
| v2 | Monthly summary email via Apps Script trigger; backup copy of Sheet |
| v2 | Savings goals; multi-currency; partner access (second allowed email) |

### 4.5a Family Sharing & Attribution
- Sheet is owned by one Google account and shared with the partner; app allow-list in Users tab (2 users in v1).
- Each transaction and import batch shows who added it (name chip/colour dot in lists, calendar day detail and import history).
- Filter by member (Everyone / Me / Partner) in Calendar, Reports and Search; reports can split a category by member.
- Import preview and history show importer; undo allowed for any family member.
- Optional per-member monthly totals card on the Report screen.

### 4.6 Navigation (bottom tab bar)
Input · Calendar · Report · Budget · Other (Import, Categories, Recurring, Rules, Settings, Export).

## 5. API (Apps Script Web App)
JSON over POST (`action` field; Apps Script web apps don't support custom headers/CORS preflight well, so use `text/plain` body):

`listTransactions(from,to)`, `addTransaction`, `updateTransaction`, `deleteTransaction`, `bulkAddTransactions(batch)`, `undoImport(batchId)`, `listCategories/saveCategory`, `getBudgets/saveBudget`, `listRecurring/saveRecurring`, `getSettings/saveSettings`, `runRecurring` (time trigger).

Every request carries the Google ID token; server verifies signature/audience/expiry and that email ∈ Users allow-list (active). `createdBy` is always set server-side from the verified token, never from client input. Only `owner` can manage users; members can edit/delete any family entry (changes record `updatedBy`). Writes use `LockService` to avoid concurrent corruption. Responses: `{ok, data | error}`.

## 6. Non-Functional Requirements
- **Performance:** first load < 3 s on 4G; entry submit feedback < 1 s (optimistic UI). Load data per month and cache; fine for ≤ ~50k rows (Sheets limit 10M cells).
- **Security/Privacy:** no secrets in repo; Sheet not public; token verified server-side; HTTPS only; statements parsed client-side; repo may be public since it holds no data.
- **Reliability:** soft deletes, import undo, optional daily Sheet backup, offline queue with retry.
- **Compatibility:** iOS Safari & Android Chrome (primary), desktop browsers; responsive; touch targets ≥ 44 px.
- **Accessibility:** contrast AA, labels, no colour-only meaning.
- **Cost:** €0 (GitHub Pages, Apps Script quotas ample for personal use).

## 7. Project Structure
```
/web     React app (src/features/{input,calendar,reports,budget,import,settings})
/gas     Apps Script code (clasp-managed): Code.gs, auth.gs, sheets.gs
/.github/workflows/deploy.yml   build + publish to Pages
/docs    setup guide
```

## 8. Milestones
1. **M1 – Foundation:** Sheet template, Apps Script API + auth, React shell, Pages deploy, PWA.
2. **M2 – Core:** Add/edit/delete entries, categories, calendar.
3. **M3 – Reports:** monthly/annual donut + lists, drill-down.
4. **M4 – Import:** CSV then PDF parsing, preview, rules, dedupe, undo.
5. **M5 – Extras:** budgets, recurring, search, export, dark mode, offline polish.

## 9. Acceptance Criteria (samples)
- Adding an expense on the phone appears in the Sheet's Transactions tab within 3 s and in the Calendar for that date.
- Importing a statement with 120 rows where 10 already exist adds 110 and reports 10 skipped; undo removes exactly those 110.
- Annual report totals equal the sum of the 12 monthly reports and the Sheet SUM.
- A different Google account cannot read or write any data.
- App works offline for viewing cached months and queueing new entries.

## 10. Decisions & Open Items
**Decided:** no migration of existing Sheet history (start fresh); family use by two people with per-entry attribution (`createdBy`); EUR with German number/date format; sample bank statements to be supplied during implementation (M4).

**Open:**
1. Bank(s) and sample CSV/PDF (redacted) — needed at M4.
2. Partner's Google account email and display names for the Users tab.
3. Should members see/edit each other's entries (default: yes, with audit via `updatedBy`)?
4. Multiple accounts/cards in v1 or later (default: v2)?
5. Opening balance and how "Previous balance" starts.
