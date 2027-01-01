# S-204: The login page

- **Story ID:** S-204 (issue #435). Points: 2 for this story, about 11 with the four that follow.
- **Status:** approved by the tech lead on 1 Jan 2027, with all recommendations below. Step 1, this story, and step 2 ([S-207](S-207-login-session.md), [S-210](S-210-login-state.md)) are built. Of step 3 the first half, [S-212](S-212-sign-in-screens.md), is built; the rest and steps 4 and 5 follow
- **Component:** dashboard (`dashboard/`). Title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/`, `.github/`, `backend/` and `infrastructure/terraform/` are not changed. Two new packages, named below.

## Goal

People sign in to the dashboard with email, password and an authenticator app. The dashboard then asks the backend with that person's own token instead of a fixed one.

Code only, tested against a simulated Cognito. No AWS account is touched and nothing is paid for.

## Phase check

Phase 1, read-only for plant data. Signing in only decides who may look. The page sends nothing to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain. An hour without a touch signs a person out of the screen; it has no effect on the plant or on recording.

## Decisions already made

- **ADR-0008:** Amazon Cognito Essentials; "we build a styled login page"; four roles; one customer per user; the backend checks every request and the browser is never trusted. Colour always with text, usable with gloves. Session lengths were left open there; this plan proposes them.
- **ADR-0005 rule 9:** no secret in the repository.
- **S-199:** only administrators create users, with a temporary password that works for 7 days. At least 12 characters with upper case, lower case and a digit. The second factor is an authenticator app only, required in live and voluntary in test. Nobody resets a forgotten password alone. The app client has no secret and allows only SRP (a way to prove the password without sending it) and refresh tokens. Access token 1 hour, refresh token 30 days.
- **S-075, S-076:** the backend answers 401 to a missing or bad token, and 403 to a good token without exactly one role or without a usable customer.
- **S-137, S-138:** the dashboard's modes `mock` and `http`. A failed request keeps the last value on screen and shows the error.

S-137 proposed Cognito's own login page for later. This plan compares both again and comes to the other result.

## What was found

| Finding | Effect | Where it is solved |
|---|---|---|
| **Cognito gives a user 3 minutes for each step** unless the app client says otherwise. S-199 does not | **Too short to install an authenticator app and scan a code, above all with gloves.** In live every new user has to do that | Terraform, question 6. Needed before the first live user |
| The backend has no way to list the tanks of the signed-in user. The dashboard shows one configured tank | Enough for one pilot tank. **A user of a second customer would only see "Tank or device not found"** | A backend story before the second customer. Not here |
| ADR-0008 wants logins and failed logins in the audit trail. They happen between browser and Cognito, so the backend never sees them, whichever way we choose | Not recorded today. By AWS's documentation its own log, CloudTrail, records the user pool's actions | A story of its own before live. Not here |
| A switched-off user keeps a working access token for up to 1 hour, because the backend does not ask Cognito | Known since S-199. The page cannot shorten it | Accepted |
| A finished build is `mock` by default and shows made-up data. Built with `http`, it would contain the fixed token | A build for the internet must be neither | Step 1 refuses `http` in a finished build. The hosting story builds with `login` |
| **The dashboard's `package-lock.json` is not in the repository:** its `.gitignore` leaves it out, although `ci.sh` says otherwise (found while building step 1) | The exact version of a package can be pinned, but the packages that it needs itself can change from one build to the next. Not good for a login | Step 2 adds the file |
| In `http` mode the header's list of plants still shows the made-up plants (read in `DashboardHeader.tsx` while building step 1) | A wrong name beside real data | Step 5, which changes the header |

## The questions

### 1. Which way to sign in: our own form

| | Our own form with a library | Cognito's hosted page |
|---|---|---|
| New password at the first login | We build the screen | AWS's page. Not described on the pages read |
| Second factor | We build setup and code | AWS shows the QR code and asks for the code |
| Voluntary second factor in test | We can offer it | AWS's page does not offer it when it is voluntary; we would still build that screen |
| Our work | More: about five screens | Less: a redirect there and back |
| Gloves, our colours, our texts | Ours | Colours and logo can be set; the texts and the size of the buttons are AWS's |
| "Forgot password" | Our text: ask an administrator | Not found whether the link can be hidden |
| Domain | **None needed** | Needed: one under AWS's name is enough for test, our own is better for live |
| Changes to S-199 | Three numbers (question 6) | More: domain, style, a second way to sign in, the addresses to return to. **Those need the dashboard's address, which does not exist yet** |
| A foreign script in our page | Can read what is typed, and the tokens | Cannot read the password. Can still get tokens |
| Shared tablet | Sign-out is complete | AWS keeps its own login in a cookie for an hour; sign-out must end that too |
| Cost | None | None |

Both are free: 10,000 users a month, and the authenticator app is included.

**Recommended: our own form.** It is what ADR-0008 describes, needs neither a domain nor the hosting, and can be made for gloves and a shared tablet. The hosted page's one real advantage is that our page never sees the password. The hosting story should therefore send a strict rule about which scripts may run (Content Security Policy).

**The library.** Figures from the package registry on 1 Jan 2027; sizes are compressed, from public measuring services, not from our build.

| | `amazon-cognito-identity-js` 10.1.0 | `aws-amplify` 6.22.3 | `cognito-srp-helper` 2.3.5 | Write it ourselves |
|---|---|---|---|---|
| By | AWS | AWS | One person | Us |
| Last release | 22 Dec 2026 | 14 Dec 2026 | 31 Jan 2026 | |
| Licence | Apache 2.0 | Apache 2.0 | Apache 2.0 | |
| Direct dependencies | 3 | 8, also for data storage and analytics, which we do not need | 7, among them AWS's large SDK | 0 |
| Size | 27 KB | 20 KB for signing in alone, without its core package | Not measurable there | |
| SRP, new password, second factor with setup | All | All | The SRP arithmetic only | |
| Tokens in memory only | Built in | Possible | We build it | |
| Can be tested without AWS | Its requests can be redirected | Its requests have to be intercepted | Yes | |
| Downloads a week | 1.3 million (all versions) | 2.1 million | 29,000 | |

**Recommended: `amazon-cognito-identity-js`, pinned to exactly 10.1.0.** It does this one job, and its authors can be traced: AWS's repository, published from there automatically.

**Its weakness: version 10 is new.** It is a complete rewrite, first released on 10 Dec 2026, with five small releases since. Two things limit the risk. Only one of our files knows the library, and its methods have the same names as Amplify's, so changing to Amplify means changing that file. And it has to pass the tests in the AWS account before live. Who prefers the longer track record takes Amplify; the plan stays the same.

Not considered further: AWS's general SDK (no SRP), `oidc-client-ts` (only for the hosted page) and an SRP of our own (security arithmetic should not be homemade).

**For the QR code:** `qrcode.react` 4.2.0, ISC licence, no dependencies, 6 to 9 KB. It draws the code in the browser; the secret goes to no service.

### 2. Where the tokens are kept: in memory only

| | Memory | `sessionStorage` | `localStorage` | A cookie that scripts cannot read |
|---|---|---|---|---|
| Reload | Sign in again, with code | Stays signed in | Stays | Stays |
| Second tab | Own login | Own login | Shared | Shared |
| Browser closed | Gone | Gone, unless the browser restores the tab | **Still signed in** | Depends |
| Left behind on a shared tablet | Nothing | Until the tab is closed | **Yes** | Depends |
| Foreign script in the page | Harder to find the tokens, not impossible | Reads them | Reads them | Cannot read them, but can ask the backend in the user's name |
| Needs | Nothing | Nothing | Nothing | **A new part in the backend** |

**Recommended: memory.** OWASP advises against keeping login tokens in the browser's storage. The standard for browser apps (RFC 10017) says the same honest thing about all three: **no storage in the browser really protects against a foreign script that runs in our page.** Against that help few packages, React's escaping and the Content Security Policy. The cookie is the strongest way, but it changes the backend; it stays an option if a customer asks.

The price is a new login with code after each reload. The dashboard never reloads by itself. If it annoys people at the pilot, `sessionStorage` is a change of one line.

While a login is half done, the library would note the email address and a short-lived step number in `sessionStorage`, not the password (read in its code). S-207 found a way to keep that in memory too.

**Signing out in one tab signs out all tabs of that browser.** An idle tab in the background ends only itself, so it does not throw out the person who works in another.

### 3. How the page learns the pool and client numbers: a small file beside it

**Recommended:** the page first loads `/config.json` from its own address, before it shows anything:

```json
{
  "userPoolId": "<from Terraform>",
  "userPoolClientId": "<from Terraform>",
  "tankId": "<tank>",
  "deviceId": "<device>"
}
```

- The hosting story has Terraform write this file into the storage. The same build then works in test and live, as ADR-0009 wants when a release goes from one to the other. With the numbers built in, each environment would need its own build.
- **The numbers are not secret.** Everybody who opens the page can read them, and they allow nothing without a password. They stay out of the repository all the same.
- The repository gets `config.example.json` with placeholders. The developer's own copy, `public/config.json`, is ignored by Git.
- If the file is missing, damaged or not JSON, the page says "The dashboard is not set up" and stops. It never falls back to made-up data. This matters, because a web server often answers a missing file with the start page and "OK".

### 4. How long somebody stays signed in: one hour without a touch, 12 hours at most

| | Value | Enforced by |
|---|---|---|
| Without touch or key | **60 minutes**, with a warning 2 minutes before | The page |
| At most after signing in | **12 hours**, one long shift | The page, and Cognito once question 6 is done |
| Access token | 1 hour, renewed in the background | Cognito and the backend |

OWASP names 15 to 30 minutes for programs with low risk, and NIST (its AAL2 level) 1 hour idle and 24 hours in total. People watch this dashboard more than they touch it, so the plan takes the upper end. Data arriving by itself does not count as use.

The page measures with the clock, not by counting, and checks at once when a tablet wakes up. A tablet that slept for three hours shows the login, not old values.

**A screen on a wall that nobody touches would be signed out every hour.** If the pilot site wants one, it needs its own answer. Confirm with the site.

### 5. What can be tested without an AWS account

| Without an account | Only with one |
|---|---|
| Every screen and every text, by clicking too (demo login, step 3) | That Cognito accepts the SRP proof |
| The order of the steps, all refusals, no network | The real order of new password, setup and code |
| That the password is never in a request at sign-in | The real messages after wrong codes, and whether the same step can be tried again |
| Renewal, expiry, 401, 403, idle, sleep, two tabs | That the setup works within the time allowed |
| Role and customer from a token like Cognito's | What a new password is worth when the setup is broken off after it |
| | A blocked user's last hour; renewal with changing refresh tokens |

One thing was tried without an account: Cognito's public address allows requests from web pages (a plain test question to the Mumbai address, 1 Jan 2027).

The new password at the first login is sent to Cognito itself, encrypted by HTTPS. Only later sign-ins work without sending it.

### 6. What should change in S-199's Terraform

Report only; S-202 is working on those files. All three are in the app client in `cognito.tf`, about 10 lines with the test.

| Setting | Now | Proposed | Why |
|---|---|---|---|
| `auth_session_validity` | not set, so 3 minutes | **15 minutes**, the highest | **Needed before the first live user.** Time to set up the authenticator app |
| `refresh_token_validity` | 30 days | **12 hours** | The page never uses more. A stolen refresh token would otherwise work for 30 days |
| `refresh_token_rotation` | off | **on**, 60 seconds of grace; `ALLOW_REFRESH_TOKEN_AUTH` must then go | RFC 9700 and 10017 demand it, or a bound token, for browser apps. The library can do it. Free with Essentials |

## Screens and texts

One panel in the middle, with the existing `Card`, `Button` and `Badge`, in both themes. Each step shows one task. Fields and the main button are 56 px high and as wide as the panel; everything else is at least 44 px, as today. Errors stand as text with a symbol above the field, in the "fault" colour, and are read aloud by a screen reader. The code field opens the number keys. A button shows the typed password. Nothing is sent twice while a request runs.

| Screen | Text |
|---|---|
| Sign in | "Sign in". Email, Password, **Sign in**. Below: "Forgot your password? Ask your administrator. They can give you a new temporary one." |
| First login | "Choose your own password". The four rules, each with a tick or a cross and a word. New password, repeat, **Save password** |
| Set up the app | "Set up your authenticator app". 1. "Install an authenticator app on your phone." 2. "Scan this code." (QR code, always black on white) 3. "Type the 6 digits that the app shows." Below: "Cannot scan?" with the key in groups of four and a link that opens the app on this device. **Finish** |
| Code | "Enter the code from your authenticator app". 6 digits, **Continue**. "Lost your phone? Ask your administrator." |
| Still there? | "Are you still there? You will be signed out in 2 minutes." with the time running down. **Stay signed in**, **Sign out** |
| Signed out | The sign-in screen, with the reason on top (next table) |
| Account not ready | "Your account is not ready yet. It has no role or no customer, or more than one role. Ask your administrator." **Sign out** |
| Not set up | "The dashboard is not set up. Tell your administrator." |

| What happened | What the page says |
|---|---|
| Wrong email or password, blocked user, temporary password too old, too many attempts | "Sign-in failed. Check email and password. After several wrong attempts, wait up to 15 minutes. If you were given a temporary password more than 7 days ago, ask your administrator for a new one." One text for all, so it does not tell a stranger which email addresses exist |
| Wrong or used code | "This code is not right. Wait for the next one and try again. The clock of your phone must be set automatically." |
| The step took too long | "That took too long. Please sign in again." |
| No connection | "Could not reach the sign-in service. Check the network." |
| A step this page does not know | "This account needs a step that is not available here. Ask your administrator." |
| Idle, 12 hours | "You were signed out because nobody used this screen for an hour." / "You were signed out after 12 hours." |
| Login ended or blocked meanwhile | "Your login has ended. Please sign in again. If it does not work, ask your administrator." |
| The backend refuses a fresh token | "The server did not accept your login. If this happens again, tell your administrator." |

With each "signed out" text: "This screen shows no plant data now."

## How it works

**Signed in or not.** One component stands around all pages. Without a login it shows the sign-in screen and **removes the pages**, with everything they held. So no old value can stay on screen, and an answer that arrives late is dropped. The address stays, so after signing in the same page opens.

**Each request** asks for the current token first. It is renewed 60 seconds before it ends.

| Answer | What happens |
|---|---|
| 401 | The token is renewed once and the request repeated once. Refused again: signed out |
| 403 | Stays signed in. "This account may not see this data", as today |
| Renewal refused by Cognito (blocked, ended) | Signed out |
| No network | **Stays signed in.** The error shows and the connection badge says "No connection", as today |

**Signing out** clears the screen and the tokens first, then asks Cognito to cancel the refresh token without waiting for the answer. So it works without a network too.

**What the role changes on screen.** The header shows the person's name or email address, the role, and **Sign out**.

| Role | On screen |
|---|---|
| operator, maintenance | All pages with plant data. The section "Administration" (Users, Settings) is hidden, and its addresses lead to the overview |
| admin | Everything |
| service | Everything, and a badge "Support access: recorded", because the backend records each of its requests |

There is nothing to press yet that one role may do and another may not: the dashboard only reads. **The backend stays the one that decides;** the page reads the role from the token only to draw the screen.

**A user without a customer, or with two roles,** can sign in, because Cognito does not check that. The page applies the backend's rule to the token, shows "Account not ready" and asks for no plant data. Were the page wrong, the backend would still answer 403.

**The modes:**

| `VITE_API_MODE` | Login | Data | For |
|---|---|---|---|
| `mock` (default) | none | made up | Development, as today |
| `mock` with `VITE_DEMO_LOGIN=true` | demo: every step can be clicked, with accounts for each case | made up | Looking at the screens. Says "Demo. Do not type a real password." Development server only |
| `http` | none, fixed token | local backend | Development, as today. A finished build refuses it |
| `login` (new) | Cognito | backend | Test and live |

## The split

About 1,450 lines with tests, without this spec and the generated `package-lock.json`. Estimated, not measured. So five pull requests, each its own story with the next free number, in this order. Until step 5 is merged, nobody uses `login`.

| Step | Content | Lines | Points |
|---|---|---|---|
| 1, **S-204** | **Settings and token.** `/config.json`, a token that can change, 401 and 403, no `http` in a finished build. ADR-0008 gets an amendment with the decisions | 290 | 2 |
| 2 | **The session.** The library behind one file, the steps and refusals, role and customer from the token, the simulated Cognito | 300 | 3 |
| 3 | **The sign-in screens.** Email and password, new password, code, demo login, the component around all pages | 300 | 2 |
| 4 | **The second factor.** Setup with QR code at the first login; voluntary in test, from the header | 260 | 2 |
| 5 | **The shared tablet and the roles.** Idle, 12 hours, sign-out, all tabs, the header, the role's menu, "Account not ready", the guide for users | 300 | 2 |

## Files to create or change

All under `dashboard/` unless noted.

| Step | Files |
|---|---|
| 1 | `src/api/runtimeConfig.ts`, `src/api/tokens.ts`, `src/api/buildRules.ts`, `src/start.tsx`, `config.example.json` (new), `src/api/http.ts`, `src/api/client.ts`, `src/api/errors.ts`, `src/main.tsx`, `src/vite-env.d.ts`, `vite.config.ts`, `.gitignore`, `env.example`, tests. `docs/adr/ADR-0008-backend-and-dashboard.md` (amendment) |
| 2 | `src/auth/cognito.ts` (new, the only file that knows the library), `src/auth/session.ts`, `src/auth/claims.ts` (new), `src/test/fakeCognito.ts` (new), tests, `package.json`, `package-lock.json` (new in the repository), `.gitignore` |
| 3 | `src/auth/SessionGate.tsx`, `src/auth/demo.ts`, `src/auth/texts.ts`, `src/components/TextField.tsx` (new), `src/pages/LoginPage.tsx`, `src/App.tsx`, `src/api/client.ts`, tests |
| 4 | `src/pages/login/SetUpApp.tsx` (new), `src/layouts/DashboardHeader.tsx`, `package.json`, `package-lock.json`, tests |
| 5 | `src/auth/useIdle.ts`, `src/layouts/UserMenu.tsx`, `src/pages/AccountNotReadyPage.tsx` (new), `src/layouts/navigation.ts`, `Sidebar.tsx`, `DashboardHeader.tsx`, `src/App.tsx`, tests. `infrastructure/README.md`: the sentence "There is no login page yet" |
| Each | `README.md`, `CHANGELOG.md`, `PROJECT-STATUS.md`, `AGENTS.md`, `docs/stories/README.md`, this spec |

Names may still change while building. The list of files that do not count for the coverage is not changed.

## Interfaces touched

None in `interfaces/`. The page uses Cognito's public API and the backend's existing `/v1` routes.

## Acceptance criteria

**Step 1**
1. Without a valid `/config.json`, in the mode that needs it, the page says so and asks for no data. A start page sent instead of the file counts as missing.
2. Each request carries the token that is valid at that moment. After a 401 there is exactly one renewal, also with three requests at once, and one repeat. After a second 401 the login ends; after a 403 it does not.
3. A finished build cannot be made in `http` mode or with a fixed token, and `login` refuses a fixed token. `mock` and `http` work as before on the development server, without AWS.

**Step 2**
4. The password is in no request at sign-in. Tokens are never in `localStorage`, `sessionStorage`, a cookie, the address or the console.
5. Every step of Cognito leads to one of our steps or to "not available here", never to an empty page.
6. Role and customer are read by the same rule as `auth.py`, with the same cases as its tests.

**Step 3**
7. First login: temporary password, own password, signed in. All refusals show the texts above.
8. Without a login no plant data is asked for or shown, whatever the address.

**Step 4**
9. A new user with a required second factor gets through password, setup and code in one go. In test a user can set it up voluntarily.
10. The secret is shown only during the setup and is never stored or sent to anybody but Cognito.

**Step 5**
11. After 60 minutes without a touch, or 12 hours, the login ends, also when the tablet slept meanwhile. Data arriving does not count as a touch. "Stay signed in" works.
12. **However a login ends, no plant value is on the screen afterwards,** and a late answer does not bring one back.
13. Signing out works without a network and in all tabs; an idle tab ends only itself.
14. Each role sees what the table says. A user without a customer or with two roles sees "Account not ready", and no request goes out.

**Every step**
15. `dashboard/ci.sh` passes with at least 80 % line coverage. No pool or client number, email address or password in the repository, real or test. All screens can be used by keyboard, and colour never stands alone.

## Test plan

- **Automatic (Vitest):** the real library against a simulated Cognito that is handed to it in place of the network. It plays all steps and refusals with made-up numbers and tokens signed by nobody. It does not check the SRP arithmetic. The clock is simulated for renewal, idle, sleep and 12 hours. Screens are tested as a person uses them: by label, by button, by text. Both themes are checked for contrast.
- **By hand, without AWS:** each step once on a tablet size with the demo login, in the built-in browser. Then `mock` and `http` once as before. Important rules are broken on purpose once, and a test has to fail.
- **With an account, among the first tests there:** the right column of question 5, with one user for each role, one blocked, one without a customer. Needs gate 3 or the tech lead's word for the trial account.
- **On the bench:** nothing. **At the site:** once with gloves on the real tablet.

## Results

**Step 1,** on 1 Jan 2027, on a Windows PC, without AWS:

- **`ci.sh`:** passes, 315 tests, 98 % line coverage.
- **Broken on purpose:** 14 faults, one at a time. 13 made a test fail. The fourteenth changed only the wording for a damaged file: the page still says "not set up".
- **The build:** with a fixed token, and in `http` mode, it stops with a message that does not show the token.
- **In the browser,** with a finished `login` build: without `/config.json` the web server sent its start page, and the page said "The dashboard is not set up". With the file, it showed "Not signed in" and sent nothing to the backend. `mock` looks as before.
- **Not tried:** `http` mode against a running local backend. The tests cover it.
- **Size:** about 580 added lines in `dashboard/`, half of them tests, instead of the planned 290. The estimates for steps 2 to 5 are probably too low as well; check each one before it starts and split it if needed.

**Step 2** came to about 1,000 lines with tests instead of 300, so it became two stories: [S-207](S-207-login-session.md) and [S-210](S-210-login-state.md). Their results are in their own specs.

**Step 3** came to about 1,200 lines with tests instead of 300, so it became two stories as well: [S-212](S-212-sign-in-screens.md) with the gate, email and password, and S-215 with the new password, the code and the demo login.

## Out of scope

The hosting, CloudFront, a domain and the Content Security Policy. A screen for managing users. The history page. Backend and Terraform changes. The list of a user's tanks. Logins in the audit trail. Limits per plant or tank. Company single sign-on, passkeys, "remember this tablet". Other languages than English. Changing one's own password later.

## Open questions

All eight recommendations were approved by the tech lead on 1 Jan 2027.

1. **Our own form instead of Cognito's hosted page?** Recommended: yes. No domain needed, and made for gloves and a shared tablet.
2. **The library `amazon-cognito-identity-js` 10.1.0?** Recommended: yes, pinned, behind one file. It is from AWS and small, but only three weeks old in this form. Amplify is the older, larger alternative. With it, `qrcode.react` for the QR code.
3. **Tokens in memory only?** Recommended: yes. A reload then asks for password and code again.
4. **Pool and client numbers from `/config.json`?** Recommended: yes. One build for test and live.
5. **Signed out after 1 hour without a touch and after 12 hours at most?** Recommended: yes. Ask the pilot site whether a screen shall run without anybody touching it.
6. **The three settings in S-199's `cognito.tf`:** 15 minutes for each login step, 12 hours for the refresh token, changing refresh tokens? Recommended: yes, all three, as a small story of its own after S-202. The first is needed before the first live user.
7. **Five pull requests,** S-204 and four more stories? Recommended: yes.
8. **Two stories before live that this plan found:** the backend tells the page which tanks a user may see (before the second customer), and logins are recorded (ADR-0008 decision 4)? Recommended: yes, both, and neither holds up the login page.

## PR checklist notes

Branch `feature/S-204-login-page`, title `feat(dashboard): let the token and the settings change (S-204)`, `Closes #435`. No `safety` label. Co-author prinz-assists. S-202 and S-203 change the same status files; whichever is merged later takes `develop` in first. No merge and no auto-merge by the agent.

## Sources

Read on 1 Jan 2027.

- **Cognito:** [login steps, 3 minutes, lockout after wrong attempts](https://docs.aws.amazon.com/cognito/latest/developerguide/authentication-flow-things-to-know.html), [second factor](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-mfa.html), [authenticator app](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-mfa-totp.html), [answers to the steps](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_RespondToAuthChallenge.html), [setup of the app](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_AssociateSoftwareToken.html), [temporary passwords](https://docs.aws.amazon.com/cognito/latest/developerguide/managing-users-passwords.html), [error messages](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pool-managing-errors.html)
- **Tokens:** [refresh tokens and their rotation](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-the-refresh-token.html), [cancelling tokens](https://docs.aws.amazon.com/cognito/latest/developerguide/token-revocation.html), [blocking users](https://docs.aws.amazon.com/cognito/latest/developerguide/how-to-manage-user-accounts.html), [app client](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_CreateUserPoolClient.html), [the same in Terraform 6.75.0](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/cognito_user_pool_client)
- **Hosted page, price, log:** [managed login](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-managed-login.html), [its domain](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-assign-domain.html), [prices](https://aws.amazon.com/cognito/pricing/), [CloudTrail](https://docs.aws.amazon.com/cognito/latest/developerguide/logging-using-cloudtrail.html)
- **Libraries:** [amazon-cognito-identity-js](https://github.com/aws/amazon-cognito-identity-js) (description, list of changes, published code) and its [package](https://www.npmjs.com/package/amazon-cognito-identity-js), [aws-amplify](https://www.npmjs.com/package/aws-amplify) with its [sign-in](https://docs.amplify.aws/react/frontend/auth/sign-in/) and [tokens](https://docs.amplify.aws/react/build-a-backend/auth/concepts/tokens-and-credentials/), [cognito-srp-helper](https://www.npmjs.com/package/cognito-srp-helper), [qrcode.react](https://www.npmjs.com/package/qrcode.react). Sizes: [bundlejs](https://bundlejs.com/), [Bundlephobia](https://bundlephobia.com/)
- **Security:** OWASP on [browser storage](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html) and [sessions](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) (the idle times, and the NIST values it quotes), [RFC 10017](https://www.rfc-editor.org/rfc/rfc10017.html) on browser apps (August 2026), [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html) section 2.2.2 on refresh tokens
