# S-210: The state of the login

- **Story ID:** S-210 (issue #441, second half of step 2 of 5 of [S-204](S-204-login-page.md)). Points: 1
- **Status:** approved by the tech lead on 1 Jan 2027 with S-204's plan, and with the split of step 2 if it grows too large. Built
- **Component:** dashboard (`dashboard/`). Title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/`, `.github/`, the backend and Terraform are not changed. Needs [S-207](S-207-login-session.md) first.

## Goal

The dashboard knows at every moment who is signed in, or how far a sign-in has come, as one clear state that the screens of steps 3 and 4 can draw. Every request to the backend can take its token from there. Code only, tested against a simulated Cognito; nobody uses it until step 5 of S-204 is merged.

## Phase check

Phase 1, read-only for plant data. This only decides who may look. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-204:** the login in memory only; 401 and no network as in its table; role and customer only for drawing the screen, by the backend's rule.
- **S-207:** everything that knows Cognito is in `src/auth/cognito.ts`.

## Design

**One state,** in `src/auth/session.ts`:

| State | Holds |
|---|---|
| `sign-in`, `new-password`, `code` | Whether a request is running, and what went wrong last |
| `set-up-app` | The same, with the secret and the address for the QR code. Gone with the next step |
| `signed-in` | Role and customer, or nothing if the account is not ready |

- After "no connection", a wrong code or a password that was not accepted, the same step stays. After everything else the sign-in starts again, with the reason.
- While a request runs, nothing is sent a second time.
- **Each login is a new object,** dropped with everything in it at the end. An answer that arrives later changes nothing, and a login that Cognito opens after the person gave up is cancelled at once.

**The token for the requests** (the place that S-204's step 1 left for it):

| What happens | Result |
|---|---|
| The backend refuses a token | It is renewed once. If that happened already, the newer one is used |
| The backend refuses the new token too | Signed out, reason `not-accepted` |
| Cognito refuses the renewal | Signed out, reason `ended` |
| No network | Still signed in; the request fails with "Could not reach the server" |
| A late answer to a token of an earlier login | Nothing. It can neither end nor use the login of the next person |

**Role and customer,** in `src/auth/claims.ts`, by the rule of `backend/tankapi/auth.py` and with the same test cases. They follow the newest token, so a changed role shows within an hour. The customer stays text, because 18 digits do not fit a JavaScript number.

**Signing out** clears the state and the tokens first. Cognito is asked afterwards, and nobody waits for it.

## Files to create or change

| File | Change |
|---|---|
| `dashboard/src/auth/session.ts`, `dashboard/src/auth/claims.ts` (new), their tests | As above |
| `dashboard/src/api/tokens.ts`, `dashboard/README.md` | A comment; the description |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md`, `docs/stories/S-204-login-page.md` | This story |

## Interfaces touched

None.

## Acceptance criteria

1. Each step and each problem is one state, and nothing is sent twice.
2. The rules in the table about the token hold, also with three requests at the same moment.
3. After a sign-out nothing of the login is left: no token, no role, no secret. No late answer brings it back.
4. Role and customer follow the same rule as `auth.py`, with the same cases as its tests.
5. Nothing gets into the browser's storage, a cookie, the address or the console.
6. `dashboard/ci.sh` passes with at least 80 % line coverage.

## Test plan

- **Automatic (Vitest):** the real library against the simulated Cognito of S-207, and the real HTTP client against a simulated backend.
- **Broken on purpose:** each rule once, in a copy; a test has to fail.
- **Only with an account:** what S-207 lists, and that a changed role arrives with the next renewal.
- **Bench:** not needed.

## Results

On 1 Jan 2027, on a Windows PC, without AWS and without a connection to a real Cognito:

- **`ci.sh`:** passes, 385 tests, 41 of them new, 98.8 % line coverage, every line of both new files included.
- **Broken on purpose:** 14 faults, one at a time in a copy, and each made a test fail. Among them: a token written into `sessionStorage` or a cookie, a late renewal that brings a login back after the sign-out, a sign-out that does not clear, an old token used for the next person, two roles accepted. The unchanged copy passes.
- **Size of the change:** about 430 lines, more than half of them tests.

## Out of scope

The screens (steps 3 and 4), idle time, 12 hours in the page, all tabs, header and role's menu (step 5), and removing the pages with their plant data at a sign-out (step 3). `client.ts` still has nobody signed in until step 3.

## Open questions

None.

## PR checklist notes

Branch `feature/S-210-login-state`, title `feat(dashboard): add the state of the login (S-210)`, `Closes #441`. Built on S-207's branch: merge that first, then take `develop` in here. No `safety` label. Co-author prinz-assists. No merge and no auto-merge by the agent.
