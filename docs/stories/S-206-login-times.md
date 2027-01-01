# S-206: The times of a login

- **Story ID:** S-206 (issue #437, from question 6 of [S-204](S-204-login-page.md)). Points: 1
- **Status:** approved by the tech lead on 1 Jan 2027. Built
- **Component:** `infrastructure/`. Title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/`, `.github/`, the backend and the dashboard are not changed.

## Goal

The Terraform files give a new user enough time to set up the authenticator app, and end a login after one long shift. Code only: nothing is applied, no AWS account is touched and nothing is paid for.

## Phase check

Phase 1, read-only for plant data. This only decides how long somebody may look. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-204, question 6:** the three settings below, all approved.
- **S-204, question 4:** signed in for 12 hours at most.
- **S-199:** everything else about the login stays as it is.

## Design

All in the app client `aws_cognito_user_pool_client.spa`:

| Setting | Before | Now | Why |
|---|---|---|---|
| `auth_session_validity` | AWS's 3 minutes | 15 minutes, the longest AWS allows | Time to install the app and scan the code |
| `refresh_token_validity` | 30 days | 12 hours | A stolen refresh token works for a shift, not a month |
| `refresh_token_rotation` | off | on, 60 seconds of grace | Each renewal gives a new refresh token; the old one works for 60 more seconds in case the answer got lost |
| `explicit_auth_flows` | SRP and `ALLOW_REFRESH_TOKEN_AUTH` | SRP only | AWS does not allow that flow together with rotation |

**The 12 hours count from the sign-in.** By AWS's description, a new refresh token is valid only for the time left on the first one.

**For the sign-in screens:** the login can be renewed only with Cognito's `GetTokensFromRefreshToken`. The older way, `REFRESH_TOKEN_AUTH`, is refused.

## Files to create or change

| File | Change |
|---|---|
| `infrastructure/terraform/cognito.tf` | The settings |
| `infrastructure/terraform/tests/login.tftest.hcl` | Two new tests; the flows without the old one |
| `infrastructure/README.md`, `docs/stories/S-199-user-login.md` | The new times |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story; S-204 and S-205 become Done |

## Interfaces touched

None.

## Acceptance criteria

1. Each step of a sign-in may take 15 minutes.
2. The refresh token works for 12 hours.
3. Each renewal gives a new refresh token with 60 seconds of grace, and `ALLOW_REFRESH_TOKEN_AUTH` is gone.
4. A test fails when one of these is changed, and `infrastructure/check.sh` passes.

## Test plan

- **Automatic:** Terraform's own tests with a mocked AWS.
- **By hand:** each setting is broken on purpose once, in a copy, and a test has to fail.
- **Only with an account, so among the first tests there:** a new user has 15 minutes for the authenticator app; a renewal gives a new refresh token; the old one is refused after a minute; the login ends 12 hours after the sign-in, also with renewals.
- **Bench:** not needed.

## Results

On 1 Jan 2027, on a Windows PC, with no AWS login and no `aws` command in reach:

- **`check.sh`:** passes, 49 tests, two of them new.
- **Broken on purpose:** eight faults, one at a time in a copy, and each made the right test fail: session time missing and 5 minutes; refresh token of 30 hours and of 12 days; rotation missing and disabled; no grace; the old flow back. The unchanged copy passes.

## Out of scope

The login page, the backend, and the hand-made pool of S-113, whose commands stay as they were.

## Open questions

None.

## PR checklist notes

Branch `feature/S-206-login-session-settings`, title `feat(dashboard): set the times of a login (S-206)`, `Closes #437`. No `safety` label. No merge and no auto-merge by the agent.

## Sources

Read on 1 Jan 2027: [app client in Terraform provider 6.75.0](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/cognito_user_pool_client) (limits: 3 to 15 minutes, 60 minutes to 10 years, 0 to 60 seconds), [refresh tokens and their rotation](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-the-refresh-token.html), [CreateUserPoolClient](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_CreateUserPoolClient.html).
