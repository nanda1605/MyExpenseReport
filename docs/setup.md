# Setup

How to create the Google Sheet and its Apps Script project, the Google OAuth client, how to publish the app on GitHub Pages, and the manual checks that unit tests cannot cover.

## 1. Create the Sheet and push the Apps Script code

You need Node.js and the Google account that will own the data.

1. In Google Drive, create a new spreadsheet named **Expense Tracker**.
2. Open **File → Settings** and set the locale to **Germany** and the time zone to **(GMT+01:00) Berlin**. The code reads date cells in the Sheet's time zone.
3. Open **Extensions → Apps Script**. This creates the Apps Script project bound to the Sheet. Under **Project Settings**, copy the **Script ID**.
4. Turn on the Apps Script API for your account: <https://script.google.com/home/usersettings>.
5. From the repository root:

   ```sh
   cd gas
   npx @google/clasp login
   ```

   Create `gas/.clasp.json` (it is gitignored, so the Script ID stays out of the repository):

   ```json
   { "scriptId": "<your Script ID>", "rootDir": "." }
   ```

   Then push the code. `--force` replaces the project's default `Code.gs` and manifest:

   ```sh
   npx @google/clasp push --force
   ```

   `.claspignore` keeps the tests, `test/` and the npm files out of the push.

6. Reload the Apps Script editor. Choose **seedSheet** in the function menu and click **Run**. Approve the permissions it asks for: access to **this** spreadsheet only (the code is marked `@OnlyCurrentDoc` and never opens another one), and connecting to an external service, which is Google's token check (section 4). The log ends with `seedSheet: done`.

   `seedSheet` is safe to run again: it creates missing tabs, re-applies the plain-text format and only seeds Categories and Settings while they are empty. It stops with an error if a tab exists with a different header row.

7. In the **Users** tab, add your own row by hand. This is the only row entered by hand; you add your partner later on the Users screen in the app (task 2.10c).

   | email | displayName | role | color | active |
   |---|---|---|---|---|
   | your Google account email | your name | `owner` | `#0f766e` | `TRUE` |

## 2. Manual checks (task 1.5)

Run these once, in this order, on the freshly seeded Sheet before any real data goes in. Fill in the Result column.

| # | Check | How | Target | Result |
|---|---|---|---|---|
| 1 | Tabs | The Sheet has exactly Transactions, Categories, Budgets, Rules, Imports, Users, Settings, each with a bold, frozen header row | 7 tabs | |
| 2 | Categories | The Categories tab has 17 expense and 7 income rows, ids such as `electric-bill` | 24 rows | |
| 3 | Settings | The Settings tab has one row: `EUR`, `de-DE`, `1`, `0`, empty | 1 row | |
| 4 | Text stays text | Run **checkSheetRoundTrip**. It writes one row with the date `2026-03-01`, the note `=1+1`, the account `'=x`, the name `+1+1` and the hash `1e5`, reads it back and deletes it | every log line `ok`, last line `every field kept` | |
| 5 | Read speed, and text in new rows | In a **copy** of the Sheet (see below), run **benchmarkReadColumns**. It adds 50,000 rows to the copy's Transactions tab, which takes a few minutes, and logs the time for `readColumns(id, date, deleted)` and whether every date and hash cell stayed text after the sheet grew past its first 1,000 rows | < 1000 ms, and `Every date and hash cell stayed text` | |

If check 4 fails, do not enter data. Note which fields failed and raise it. The likely cause is that a column lost its plain-text format, which **Format → Number → Plain text** on that column fixes, or that Sheets treats `=…`, `+…` or apostrophe text differently than the code assumes (`SheetsRepo.literal`), which needs a code change.

Checks 5 and 6 (task 2.2) run in a throwaway copy of the Sheet:

1. Push the latest code to your Sheet's project (section 1, step 5). A copy takes the script as it is at that moment.
2. Choose **File → Make a copy** and give the copy a name containing **benchmark**, for example `Expense Tracker benchmark`. If the Sheet already holds transactions, select rows 2 to the end of the **copy's** Transactions tab and choose **Delete → Clear contents**, which keeps the formats. Delete any older benchmark copy.
3. In the copy, open **Extensions → Apps Script** and run **benchmarkReadColumns** (check 5), then **benchmarkListTransactions** (check 6). Both refuse to run in a spreadsheet whose name does not contain "benchmark", so they cannot touch the real Sheet.

| # | Check | How | Target | Result |
|---|---|---|---|---|
| 6 | Listing a month | In the benchmark copy, after check 5, run **benchmarkListTransactions** | < 2000 ms | |

Then move the copy to the trash.

If check 5 reports that some cells are no longer text, the real Sheet will have the same problem once it passes 1,000 transactions: raise it before that happens.

## 3. Google OAuth client (task 1.6b)

The app and the sign-in check (section 4) need an OAuth client ID. It is a public identifier, not a secret, but keep it out of the repository: the app reads it from a build variable (section 5) and Apps Script from a script property.

1. Open the [Google Cloud console](https://console.cloud.google.com/) with the owner's Google account and create a project, for example **Expense Tracker**.
2. Open **Google Auth Platform** (APIs & Services → OAuth consent screen).
   - **Branding:** app name **Expense Tracker**, your email as the support and developer contact.
   - **Audience:** user type **External**, publishing status **Testing**. Under **Test users**, add both family Google accounts. While the app is in Testing, only these accounts can sign in at all, which is a second gate besides the Users tab.
   - **Data access:** add the scopes `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile`. They are non-sensitive, so no Google review is needed.
3. Under **Clients**, create a client of type **Web application**, named for example **Expense Tracker web**.
   - **Authorised JavaScript origins:**
     - `https://nanda1605.github.io`, where the app and the sign-in spike run. If you publish under another account or a domain of your own, use that origin instead.
     - `http://localhost` and `http://localhost:5173`, for running the app locally (task 1.7). Google asks for both.
   - **Authorised redirect URIs:** the app stays signed in with a silent redirect ([decision](decisions/sign-in-spike.md#decision)), so every address it runs at must be listed, matching exactly, including the trailing slash:
     - `http://localhost:5173/`, for running the app locally (task 1.7).
     - `https://nanda1605.github.io/MyExpenseReport/`, the published app (section 5). The capitals must match the repository name.
     - `https://nanda1605.github.io/sign-in-spike/`, the sign-in spike. Remove it when the spike is deleted.
4. Copy the **Client ID** (`….apps.googleusercontent.com`). The client secret is not used by the app; only the OAuth Playground smoke test in section 4 needs it.

Changes to origins and redirect URIs can take a few minutes, sometimes longer, to take effect.

## 4. Sign-in verification (task 1.4)

The Web App accepts a request only if its Google ID token was issued for your OAuth client.

1. In the Apps Script editor open **Project Settings → Script Properties**.
2. Add `CLIENT_ID` with your OAuth web client id (`….apps.googleusercontent.com`). Keep it out of the repository.

Without it, every request returns `UNAUTHENTICATED`.

`INTERNAL` on every request means the check itself could not run (Google unavailable, quota used up, or
the script not authorised to make external requests). The execution log has the reason.

### Deploy the Web App

In the Apps Script editor choose **Deploy → New deployment**, type **Web app**, with **Execute as: Me** and **Who has access: Anyone**. "Anyone" is meant: every request still needs a Google ID token of an active user. Copy the **Web app URL** (ending in `/exec`) and the **Deployment ID**.

**After every `clasp push`, update that deployment.** A push alone does not change what the URL runs:

```sh
cd gas
npx @google/clasp push
npx @google/clasp deploy -i <Deployment ID>
```

Using `-i` with the same ID keeps the URL. A new deployment would get a new URL, and the app would still call the old one.

### Smoke test

To check the server on its own, get a test ID token from Google's OAuth Playground:

1. In Google Cloud Console, add `https://developers.google.com/oauthplayground` to your OAuth web client's
   authorised redirect URIs.
2. Open the [OAuth Playground](https://developers.google.com/oauthplayground), and in the settings (gear)
   tick **Use your own OAuth credentials** and enter the client id and secret.
3. Authorise the scopes `openid email profile`, then **Exchange authorization code for tokens** and copy
   `id_token`.
4. When you have finished testing, remove the redirect URI again.

Then call `getMe`:

```sh
curl -L -H 'Content-Type: text/plain' --data '{"action":"getMe","token":"<ID token>"}' '<Web App URL>'
```

- A valid token returns your profile if its email is an `active` row in the Users tab, and `FORBIDDEN` otherwise.
- A wrong or expired token returns `UNAUTHENTICATED`.

Redeploy and call once more to confirm there is no load-order `ReferenceError`.

## 5. Publish the app (task 1.8)

Finish sections 1, 3 and 4 first.

### 1. Make the repository public

GitHub Pages does not publish from a private repository on the free plan. A public repository shows the code **and its whole history**, including commit author email addresses, so look through both first. Then **Settings → General → Danger Zone → Change visibility**.

The published app itself contains only the two identifiers below. They are public by design; the data stays in your private Sheet.

### 2. Configure GitHub

1. **Settings → Pages → Build and deployment → Source:** **GitHub Actions**.
2. **Settings → Secrets and variables → Actions → Variables**, add two repository **variables** (not secrets):

   | name | value |
   |---|---|
   | `VITE_GOOGLE_CLIENT_ID` | the OAuth client ID (section 3) |
   | `VITE_GAS_URL` | the Web app URL (section 4) |

3. **Actions → Deploy → Run workflow**, on `main`.

From then on every push to `main` runs the tests and, if they pass, publishes the app at `https://nanda1605.github.io/MyExpenseReport/`. Until both variables are set, the workflow only runs the tests.

If you change a variable, run the workflow again: the values are built into the app.

Every site under `nanda1605.github.io` shares one origin, so another site published there could read what this app stores on a phone. Publish only your own code there, and remove the sign-in spike's repository and redirect URI when you no longer need them.

### 3. Install on a phone

Open the address and sign in. Then:

- **Android (Chrome):** menu ⋮ → **Install app** (or **Add to Home screen**).
- **iPhone (Safari):** **Share → Add to Home Screen**. The installed app keeps its own sign-in, so sign in once more inside it.

A new version is downloaded in the background while the app is open with a connection. It takes over only after the download has finished **and** every window and tab of the app has been closed. The launch that first finds an update therefore still shows the old version: close everything and open the app again.

### 4. Check the published app

| # | Check | How | Result |
|---|---|---|---|
| 7 | Another account is refused (US-4) | Sign in with a Google account that is a test user of the OAuth client but has no row in the Users tab. It must show "not authorised" and no data | |
| 8 | Entry reaches the Sheet (US-1) | Add an expense on a phone. It is in the Sheet within 3 seconds and on the calendar | |
| 9 | Offline (US-5) | Switch on airplane mode, close the installed app completely and start it again, then add an expense: it shows as "pending sync". Reconnect. The app asks you to **sign in again**, because it started without a connection; sign in. The row then appears in the Sheet | |

## 6. Offline and first load (task 5.6)

### Automatic check

`npm --prefix web run test:pwa` builds the app, serves it and drives Chrome through it, with stand-ins
for Google and the server. The workflow runs it on every push. It fails if:

- the script loaded at the start is over 250 KB gzipped, or pdf.js or Recharts is part of it;
- a file under `assets/` is not precached, so would be missing offline;
- with the server stopped and Chrome offline, the app does not open on the cached month without a sign-in
  wall, cannot queue two entries, or cannot load the report chart, the PDF export or the PDF import;
- after reconnecting and signing in, the two entries do not each reach the server exactly once.

### Measured on 2026-12-30

Lighthouse 13, mobile, its default simulated slow 4G (150 ms round trip, 1.6 Mbit/s, CPU 4x slower),
three runs each, of the sign-in screen (what a first visit loads):

| build | content shown (LCP) | fully interactive | downloaded |
|---|---|---|---|
| this version, served from a computer | 1.0 s | 3.3 to 3.8 s | 270 KiB |
| the then published, older version, on GitHub Pages | 0.9 to 1.5 s | 3.5 to 4.1 s | 320 KiB |

The target of under 3 s is met for content on screen. The time to interactive is above it. Script at
the start: 94 KB gzipped.

### Check on a phone

Publish first, then open the app once online and close it fully, **twice**, so the new version takes over.

| # | Check | How | Result |
|---|---|---|---|
| 10 | Cached month offline | Online, open this month and last month in the calendar. Airplane mode, force-close, reopen: no sign-in wall, both months show | |
| 11 | Two queued entries | Still offline, add two expenses: the header shows "2 pending sync" | |
| 12 | Sync once | Reconnect, sign in again under **Other**. The badge clears and each entry is in the Sheet once | |
| 13 | Screens offline | Offline, the report chart shows and **Other → Import** opens | |

## 7. Add Shares to an existing Sheet

The server goes first: the new app calls actions the old one does not have.

1. In `gas/`, run `npx @google/clasp push`.
2. In the Apps Script editor, run **seedSheet**. It adds the **Securities** and **ShareTrades** tabs and leaves the data in the others as it is.
3. Update the deployment: `npx @google/clasp deploy -i <Deployment ID>`.
4. Publish the app (section 5).
5. In the app, open **Shares → Input → + New share**. Prices come from `GOOGLEFINANCE`, which fills the `quote` column of **Securities**. A new price can take a moment: press **Refresh** on Portfolio.

Do not type in the `quote` column. Saving the share in the app rewrites its formula.

## Run it on your computer

Copy `web/.env.example` to `web/.env.local`, fill in the same two values, then:

```sh
cd web
npm ci
npm run dev
```

To try the installable build, run `npm run build` and `npx vite preview`. The development server has no service worker.
