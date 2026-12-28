# Decision: Google sign-in in the installed PWA (task 1.6b spike)

**Status: decided from the iPhone test (25 December 2026). Android has not been tested.** Task 1.7 follows the decision below.

## Question

Does Google sign-in work in the app once it is installed to the home screen, on iOS Safari (strict tracking prevention, no third-party cookies) and on Android Chrome? Specifically:

1. Which sign-in method works in the installed app?
2. After the app is force-closed and reopened, can it get a new token without the user doing anything?
3. After the ID token expires (about 1 hour), can it get a new one silently?

## The test page

- Live at <https://nanda1605.github.io/sign-in-spike/>, from the public repository `nanda1605/sign-in-spike`. The same source is in `spike/sign-in/` in this repository.
- Keep it until Android has been tested, or it is decided that Android will not be. Then delete the repository and remove its redirect URI from the OAuth client.
- The page never sends a token anywhere and stores none. It keeps a log on the device of each attempt: method, platform, browser tab or installed, and the outcome with the email and expiry. A sign-in is credited to A or B by how Google reports it happened (`select_by`), not by which control set up the library last.

It tries three methods:

| | Method | How it works |
|---|---|---|
| A | Google button, popup | Google Identity Services (GIS) `renderButton`. Opens Google's sign-in in a popup, which hands the ID token back to the page. |
| B | One Tap, silent | GIS `prompt()` with `auto_select`. Signs a returning user in without a click if Google allows it. |
| C | Redirect | A full-page OpenID Connect redirect to Google (`response_type=id_token`). Google returns to the page with the ID token in the URL fragment. "Silent" adds `prompt=none` and the last email as `login_hint`: it returns a token without any screen, or an error such as `login_required`. |

## Background, from Google's documentation (not results)

- GIS also has `ux_mode: 'redirect'`, but it POSTs the token to a server address (`login_uri`). GitHub Pages cannot receive a POST, so it is not tested here. Using it would need the Apps Script web app as that address: this is the plan's fallback if nothing else works.
- An ID token lasts about 1 hour, and GIS gives no refresh token. Staying signed in therefore means getting a fresh ID token silently, with B or the silent version of C.
- Safari blocks third-party cookies, so a hidden-iframe silent sign-in is not an option there. That is why the silent check in C is a full-page navigation.

## How to run the test

You need the OAuth client from [setup.md, section 3](../setup.md#3-google-oauth-client-task-16b), with `https://nanda1605.github.io` as an authorised JavaScript origin, `https://nanda1605.github.io/sign-in-spike/` as an authorised redirect URI, and both Google accounts as test users.

Do this on the iPhone (Safari) and on the Android phone (Chrome):

1. **Browser tab (baseline).** Open the page, enter the client ID, and try A, B and C. They should all work here; if they do not, the setup is wrong and the installed results mean nothing.
2. **Install.** iPhone: Share → **Add to Home Screen**. Android: ⋮ → **Install app** (or **Add to Home screen**). Open the installed app. On iPhone, the installed app has its own storage, so enter the client ID again.
3. **Sign in, installed.** Try A, then C. For each, note whether Google's page opens inside the app or switches to the browser, and whether you end up back in the app. The log shows the outcome.
4. **After a restart.** Force-close the app (swipe it away) and reopen it. Try B, then the silent C. Or set **On launch** to one of them and reopen. Each start adds an **app started** entry to the log: after a force-close it should say **new session**. If it says **same session**, the phone kept the app's session, so the on-launch attempt did not run; press the buttons instead.
5. **After the token expires.** Wait until the current token shows as expired (more than 1 hour), then reopen the app and try B and the silent C.
6. **Copy the log** (button at the bottom) and paste it under Raw logs below.

## Results

Fill in ✅ works, ❌ fails, or ⚠️ works with a catch (say which in Notes).

| Check | iPhone, installed | Android, installed | Notes |
|---|---|---|---|
| All methods in a normal browser tab (baseline) | | | Not in the logs below |
| A: popup button signs in | ✅ | | |
| C: redirect signs in and returns into the installed app | ✅ | | |
| B: silent One Tap after a restart | ❌ | | `not displayed: suppressed_by_user` |
| C: silent redirect after a restart | ✅ | | |
| B: silent One Tap after the token expired | ⚠️ | | Worked once, but only after A had just issued a new token |
| C: silent redirect after the token expired | ✅ | | 23:50 UTC, about 8 hours after the previous token expired |

### Raw logs

iPhone, installed app. Times are UTC on 25 December 2026. The account address is left out.

| Time | Attempt | Outcome |
|---|---|---|
| 11:25:20 | app started (new session) | |
| 11:28:38 | A popup button | signed in |
| 11:28:42 | B silent One Tap | not displayed: suppressed_by_user |
| 11:28:55 | B silent One Tap | no token within 15 s |
| 11:29:04 | B silent One Tap | not displayed: suppressed_by_user |
| 11:29:10 | C redirect | signed in |
| 11:29:18 | C silent redirect | signed in |
| 11:29:28 | B silent One Tap | not displayed: suppressed_by_user |
| 11:38:29 | app started (new session) | |
| 11:38:30 | B silent One Tap | not displayed: suppressed_by_user |
| 11:41:38 | app started (new session) | |
| 11:41:46 | C silent redirect | signed in |
| 14:31:47 | app started (new session) | |
| 14:31:54 | A popup button | signed in |
| 14:31:58 | B silent One Tap (auto) | signed in |
| 14:32:04 | C redirect | signed in |
| 14:32:07 | C silent redirect | signed in |
| 23:50:36 | C silent redirect | signed in |

## Decision

- **Sign-in:** the Google Identity Services button (A).
- **Staying signed in, after a restart or after the token expires:** the silent redirect (C, `prompt=none` with `login_hint`).
- **One Tap (B) is not used:** it was often suppressed.
- **Android:** not tested. Run the same steps before a partner relies on the app on Android.

What this means for later tasks:

- The app's own address must be an authorised redirect URI on the OAuth client (task 1.8).
- The silent redirect reloads the page, so task 1.7 must not start it while offline or in a loop, and must not rely on anything held only in memory across it.

How to read the results:

- **A works installed on both phones:** task 1.7 uses the GIS button for sign-in, and B or the silent C, whichever worked after a restart and after expiry, for staying signed in.
- **A fails on a phone but C works:** task 1.7 signs in with the redirect (C) and stays signed in with the silent C. The app's own address then has to be an authorised redirect URI (task 1.8), and the plan's injected GIS stub for 1.7 becomes a redirect helper.
- **Neither works reliably on a phone:** stop and re-plan sign-in before task 1.7, for example a redirect through the Apps Script web app.
- **No silent method works after a restart:** the app asks the user to tap "Sign in" on each launch. The plan's offline cold start still works, because it only needs the stored profile, but saving entries waits for a sign-in.
