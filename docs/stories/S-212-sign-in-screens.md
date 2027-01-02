# S-212: The sign-in screen and the gate

- **Story ID:** S-212 (issue #450, first half of step 3 of 5 of [S-204](S-204-login-page.md)). Points: 1 of the 2 planned for step 3
- **Status:** approved by the tech lead on 1 Jan 2027 with S-204's plan. Built
- **Component:** dashboard (`dashboard/`). Title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/`, `.github/`, the backend, Terraform, `package.json` and `package-lock.json` are not changed.

## Goal

In the mode `login`, nobody sees plant data without signing in. A person signs in with email and password, and then sees the page whose address was opened. Code only, tested against a simulated Cognito. Nobody uses `login` until step 5 of S-204 is merged.

**Why two stories:** with its tests, step 3 came to about 1,200 lines instead of the planned 300. S-212 is the gate around all pages with the first screen. S-215 adds the steps after the password and the demo login. Until it is merged, an account that needs one of those steps reads "This account needs a step that is not available here", with a way back.

## Phase check

Phase 1, read-only for plant data. This only decides who may look. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-204:** the screens, their texts and sizes, and that the pages are removed without a login. One text for every refused sign-in, so it does not tell which email addresses exist.
- **S-210:** the state that the screens draw. They hold no login logic of their own.
- **ADR-0008:** colour always with text, usable with gloves.

## Design

**The gate,** `src/auth/SessionGate.tsx`, stands around all pages. Without a login the pages are removed, not hidden, with every value they held. An answer that arrives later finds nobody. The address stays. In `mock` and `http` it does nothing.

**The screen.** Fields and main button are 56 px high. A problem stands above the fields, as text with a symbol in the "fault" colour, and is read aloud at once. While a request runs, the button says "Please wait…" and the fields cannot be changed.

- After a refusal the email address stays, and the password is cleared. Without a network both stay.
- **The password is never in the page's HTML.** React copies a field's value there if the program controls the field, so the form reads the field only when it is sent.
- A shown password is ordinary text for the browser. Spelling help is off, because some browsers send such text to a service.

**Texts that the plan did not have,** in the same plain style. All texts are in `src/auth/texts.ts`.

| Where | Text |
|---|---|
| Cognito refuses a new password (S-207 found it missing) | "This password was not accepted. Please choose another one." |
| A field is empty | "Type your email and your password." |
| While a request runs | "Please wait…" |
| Way out of a later step | "Back to sign in" |

## Files to create or change

Under `dashboard/` unless noted.

| File | Change |
|---|---|
| `src/auth/SessionGate.tsx`, `src/auth/texts.ts`, `src/components/TextField.tsx`, `src/pages/login/StepForm.tsx` (new) | The gate, the texts, a field for gloves, the frame of each step |
| `src/pages/LoginPage.tsx` | The sign-in screen in place of the placeholder |
| `src/App.tsx`, `src/api/client.ts`, `src/api/tokens.ts` | The gate around the pages; the login in the mode `login`, and its token for each request |
| `src/components/Button.tsx`, `src/index.css` | One main button; stronger edges for fields; the second button in the full text colour |
| `src/auth/SessionGate.test.tsx`, `src/pages/LoginPage.test.tsx`, `src/test/user.ts` (new), `src/api/client.test.ts`, `src/pages/pages.test.tsx` | Tests |
| `README.md`, `env.example` | The description |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md`, `docs/stories/S-204-login-page.md` | This story |

## Interfaces touched

None.

## Acceptance criteria

1. Without a login no plant data is asked for or shown, whatever the address. After signing in, the page of that address opens.
2. However a login ends, no old value stays and no late answer brings one back, also not for the next person.
3. All refusals show the plan's texts, and none shows which email addresses exist.
4. Nothing is sent twice while a request runs.
5. Password, token and email address never get into the HTML, the browser's storage, a cookie, the address, the console or an error text. The email address is only in its field.
6. Usable by keyboard alone. Fields and main button 56 px, everything else at least 44 px. Colour never stands alone.
7. `mock` and `http` work as before. `dashboard/ci.sh` passes with at least 80 % line coverage.

## Test plan

- **Automatic (Vitest):** the whole app in `login` mode between the simulated Cognito of S-207 and a simulated backend; the screen as a person uses it, by label and button.
- **Broken on purpose:** each rule once, in a copy; a test has to fail.
- **By hand:** in the built-in browser, with S-215's demo login, at tablet size and in both themes, under the rule for scripts and styles that the hosting will send.
- **Only with an account:** what S-207 lists, above all that Cognito accepts the proof of the password, and its real answers. **At the site:** once with gloves on the real tablet.

## Results

On 1 Jan 2027, on a Windows PC, without AWS and without a connection to a real Cognito:

- **Type check, linter, tests, build:** pass, 401 tests, 18 of them new, 98.9 % line coverage.
- **Broken on purpose:** 15 faults, one at a time in a copy, and each made a test fail. Among them: pages only hidden, old pages kept after a sign-out, a button pressed twice, the password in the HTML, in the console and in `sessionStorage`. The unchanged copy passes.
- **In the browser:** a finished `login` build under `script-src 'self'; style-src 'self'` shows the screen without one refusal by that rule. Its way to Cognito was blocked on purpose, and it said "Could not reach the sign-in service". Nothing was in the browser's storage.
- **Found by looking and changed:** the message about missing input stayed after the input was there, and the second button was too pale.
- **On 2 Jan 2027, with `develop` taken in (S-209, S-211):** the whole `dashboard/ci.sh` passes again. The rule for scripts in the browser check was the one of S-211, apart from the address of Cognito, which was left out on purpose.
- **Size:** about 660 added lines, 300 of them tests.

## Found on the way

- **The overview goes blank if a device has no reading yet for one of its signals.** The backend then leaves the signal out, and the tank picture (`TankSchematic.tsx`) cannot handle that, so the whole page disappears. Not caused by this story and not changed here.
- After a sign-out, `src/api/http.ts` still remembers the last renewed token until the next renewal or a reload. Nobody gets it, but step 5 should clear it with the rest.
- The sign-in library writes one test entry without content into `sessionStorage` when it is loaded, and removes it at once.

## Out of scope

New password, code and demo login (S-215). The setup of the authenticator app (step 4). Idle time, 12 hours, the sign-out button, the role on the screen and "Account not ready" (step 5): until then an account without a role sees the pages with "This account may not see this data". Backend, Terraform and `.github/`.

## Open questions

None.

## PR checklist notes

Branch `feature/S-212-sign-in-screens`, title `feat(dashboard): add the sign-in screen (S-212)`. No `safety` label. Co-author prinz-assists. S-213 changes the same status files; whichever is merged later takes `develop` in first. No merge and no auto-merge by the agent.
