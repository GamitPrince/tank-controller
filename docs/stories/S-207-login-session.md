# S-207: The login session

- **Story ID:** S-207 (issue #439, step 2 of 5 of [S-204](S-204-login-page.md)). Points: 2 of the 3 planned for step 2
- **Status:** approved by the tech lead on 1 Jan 2027 with S-204's plan. Built. This is the first half of step 2; the second is [S-210](S-210-login-state.md)
- **Component:** dashboard (`dashboard/`). Title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/`, `.github/`, the backend and Terraform are not changed. One new package, named in S-204.

## Goal

The dashboard can talk to Cognito: sign in with email and password, go through every step that follows, renew the login and end it. Code only, tested against a simulated Cognito. Nothing on the screen changes, and nobody uses it until step 5 of S-204 is merged.

**Why two stories:** with its tests, step 2 came to about 1,000 lines instead of the planned 300. S-207 is everything that knows Cognito, and the lock file. S-210 puts one clear state for the screens on top, with role and customer.

## Phase check

Phase 1, read-only for plant data. This only decides who may look. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-204, question 1:** our own form, and `amazon-cognito-identity-js`, exactly 10.1.0, behind one file.
- **S-204, question 2, and ADR-0008's amendment of 1 Jan 2027:** the login is in memory only.
- **S-206:** 15 minutes for each step, 12 hours at most, and a new refresh token at each renewal. The old way to renew is refused.
- **ADR-0005 rule 9:** no secret in the repository.

## Design

**The library,** checked again on 1 Jan 2027:

| Question | Answer |
|---|---|
| From AWS? | Yes. The registry's signed record of origin names AWS's repository `aws/amazon-cognito-identity-js` and its release workflow |
| Licence | Apache 2.0. The packages that it needs: Apache 2.0, MIT, BSD and 0BSD |
| `npm audit` | No finding in what is delivered. Two in a test tool that was there before, see "Found on the way" |
| Does it renew with `GetTokensFromRefreshToken`, and keep the new refresh token? | Yes, read in the published code. It calls nothing else for that, and the name of the old way does not occur in it |

**One file knows it,** `src/auth/cognito.ts`. Each login gets an object of its own with four functions: start, answer, token, end.

| Cognito | What the page gets |
|---|---|
| New password wanted | Step "new password" |
| Setup of an authenticator app wanted | Step "set up the app" with the secret and the address for the QR code |
| Code wanted | Step "code" |
| Wrong email or password, blocked, temporary password too old, too many attempts | `refused`, one answer for all |
| Wrong or used code | `wrong-code` |
| New password not accepted | `password-not-accepted`. S-204 has no text for it; step 3 adds one |
| A step took longer than 15 minutes | `too-late` |
| No network, no answer, Cognito overloaded, or an answer that is not from Cognito | `no-connection`. The step can be repeated |
| Anything else, for example a code by SMS | `not-available` |

- **Cognito's own error texts go no further,** because they can name the user.
- **Nothing in the browser's storage, not even half way.** S-204 expected that the library notes the email address in `sessionStorage` during a sign-in. Its `forRequest`, made for servers, avoids that, so there is nothing to clean up.
- **The token** is renewed when it is asked for within its last 60 seconds. Several requests at once cause one renewal. Without a network the old token is used to its end. Only a refusal by Cognito itself ends the login.
- **The end:** from that moment the login gives no token, and then Cognito is asked to cancel the refresh token. Nobody waits for the answer.

**`package-lock.json` is in the repository now,** and `ci.sh` installs exactly what it says. The price: a fix in one of the packages arrives only when somebody updates the file.

## Files to create or change

Under `dashboard/` unless noted.

| File | Change |
|---|---|
| `src/auth/cognito.ts` (new), `cognito.test.ts` | The steps, the refusals, the token |
| `src/test/fakeCognito.ts`, `src/test/noLeaks.ts` (new) | The simulated Cognito; a check in every test that nothing gets into storage, a cookie, the address or the console |
| `package.json`, `package-lock.json` (new), `.gitignore`, `ci.sh`, `README.md` | The package and the lock file |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md`, `docs/stories/S-204-login-page.md` | This story; S-206 becomes Done |

## Interfaces touched

None in `interfaces/`. The page will use Cognito's public API.

## Acceptance criteria

1. The password is in no request at sign-in. A new password goes to Cognito only.
2. Password, token, email address and secret are never in the browser's storage, a cookie, the address, the console or an error.
3. Every step and every refusal leads to one of the answers above.
4. The token is renewed 60 seconds before its end, with the newest refresh token, once for several requests at the same moment.
5. A refusal by Cognito ends the login; no network does not.
6. After the end there is no token, at once and also without a network.
7. `ci.sh` installs exactly what `package-lock.json` says, and passes with at least 80 % line coverage.

## Test plan

- **Automatic (Vitest):** the real library against the simulated Cognito, with a simulated clock. The simulated Cognito checks the order of the steps, their 15 minutes and the changing refresh tokens. It does not check the proof of the password.
- **Broken on purpose:** each rule once, in a copy; a test has to fail.
- **Only with an account, so among the first tests there:** that Cognito accepts the proof; its real messages, and whether a step can be repeated after a wrong code; that a renewal works with changing refresh tokens, also after a lost answer; that cancelling works.
- **Bench:** not needed.

## Results

On 1 Jan 2027, on a Windows PC, without AWS and without a connection to a real Cognito:

- **`ci.sh`:** passes, 344 tests, 29 of them new, 98.7 % line coverage, every line of `cognito.ts` included.
- **Broken on purpose:** 14 faults, one at a time in a copy, and each made a test fail. Among them: the library's own storage, a renewal that keeps the old refresh token, signing out when the network is away, the password sent, an error written to the console or passed on with Cognito's text. The unchanged copy passes.
- **Found by a test:** after the end, the library still gave the token out for a moment. Our file stops that now.
- **The size** of the library with our file is 27 KB compressed, as planned. It is not in the build yet, because no screen uses it.
- **Size of the change:** about 600 lines without the lock file, two thirds of them tests.

## Found on the way

`npm audit` reports `parse5`, which the test tool `jsdom` uses: a prepared page could block it. It runs only in our tests, with our own pages, and is not delivered. The fix needs the next major version of `jsdom`, so it is a story of its own.

## Out of scope

The state for the screens, role and customer (S-210). The screens and the QR code (steps 3 and 4). Idle time and 12 hours in the page, header and role's menu (step 5). Backend, Terraform and `.github/`.

## Open questions

None.

## PR checklist notes

Branch `feature/S-207-login-session`, title `feat(dashboard): add the login with Cognito (S-207)`, `Closes #439`. No `safety` label. Co-author prinz-assists. S-209 changes the same status files; whichever is merged later takes `develop` in first. No merge and no auto-merge by the agent.

## Sources

Read on 1 Jan 2027: the published code of [amazon-cognito-identity-js 10.1.0](https://www.npmjs.com/package/amazon-cognito-identity-js) and its [record of origin](https://registry.npmjs.org/-/npm/v1/attestations/amazon-cognito-identity-js@10.1.0).
