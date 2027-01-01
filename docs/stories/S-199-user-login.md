# S-199: The user login, as code

- **Story ID:** S-199 (issue #421, step 4 of [S-196](S-196-backend-on-aws.md)). Points: 2
- **Status:** covered by the tech lead's approval of S-196 on 31 Dec 2026. Built
- **Component:** `infrastructure/`, and one test in `backend/tests/`. Title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed.

## Goal

The Terraform files describe the login: who may sign in, with which role, for which customer. The token then holds what the backend already checks.

Code only. Nothing is applied, no AWS account is touched and nothing is paid for.

## Phase check

Phase 1, read-only for plant data. People sign in to look at data. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-196, "The user login", and decision 9:** the pool, its groups, the app client, the trigger's rights, and the second factor: voluntary in test, required in live.
- **ADR-0008 decisions 2 and 3:** Cognito Essentials; the roles operator, maintenance, admin and service; one customer per user.
- **S-113:** the names, the function, no secret, and the sign-in without sending the password (SRP).
- **S-075, S-076:** what the backend asks of a token. Not changed here.

## Design

| Part | Setting |
|---|---|
| User pool | `tank-ai-users-<environment>`, Essentials, sign-in by email in any capitalisation, only an administrator creates users |
| Passwords | At least 12 characters with upper case, lower case and a digit, as in S-113. A temporary one works for 7 days |
| Second factor | Authenticator app only. Voluntary in test, required in live |
| Deletion | Live is protected |
| Customer | The field `custom:customer_id`, text of 1 to 18 digits, the same length the backend accepts |
| Groups | `operator`, `maintenance`, `admin`, `service` |
| App client | `tank-ai-spa-<environment>`, no secret. Access token 1 hour, refresh token 12 hours (30 days until [S-206](S-206-login-times.md)) |
| Trigger | `tank-ai-pre-token-<environment>`, the function of S-113 unchanged, Python 3.12 as in the backend's image |
| Trigger's log | 14 days in test, 90 in live |

**Users may change their name and nothing else.** AWS lets users change every field when the app client has no list. S-113's command had none, so users could have moved themselves to another customer and read its data. It is corrected there. The list belongs to the app client, so a test also fails when somebody adds a second one.

**Three things the plan does not name,** each can be changed later:

1. **Nobody resets a forgotten password alone; an administrator does it.** By AWS's description, a user whose only contact is an email address cannot complete the sign-in when a second factor is required and that address is also the way to recover the password. That would be every new user in live.
2. **Users cannot change their email address either.** It is their login name. An administrator changes it.
3. **The refresh token lasted 30 days,** AWS's default, which S-113 had too. Since [S-206](S-206-login-times.md) it lasts 12 hours, each renewal gives a new one, and each step of a sign-in may take 15 minutes. It is no way around a block: a blocked user gets no new access token, so the access ends within the hour.

**The backend's settings** come out as `backend_login_settings`, under the names that `auth.py` reads. Step 6 hands them to the containers.

## Files to create or change

| File | Change |
|---|---|
| `infrastructure/terraform/cognito.tf` (new) | The login |
| `infrastructure/terraform/main.tf`, `.terraform.lock.hcl` | HashiCorp's `archive` provider 2.8.1, which packs the function; for Windows and Linux |
| `infrastructure/terraform/outputs.tf` | The backend's settings |
| `infrastructure/terraform/tests/login.tftest.hcl` (new); `buckets`, `device_path` | The tests; the two others need a made-up pool |
| `backend/tests/test_login_token.py` (new) | The trigger and the token check together. Not named in the plan; no other backend file changes |
| `infrastructure/README.md` | Create, block and help a user by hand |
| `docs/stories/S-113-cognito-user-pool.md` | The corrected command |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story |

## Interfaces touched

None.

## Acceptance criteria

1. Users may change their name only, never `custom:customer_id`, and there is one app client.
2. Only an administrator creates users. The second factor is required in live, and live is protected against deletion.
3. The groups, the customer's field and the names of the settings are the ones in `auth.py`.
4. An access token works for one hour at most.
5. Only our user pool may call the trigger, and the trigger may write its own log and nothing else.
6. With what the trigger writes, the backend accepts a user with a customer and one role, and refuses one without a customer or with two roles.
7. `infrastructure/check.sh` and the backend component pass.

## Test plan

- **Automatic:** Terraform's own tests with a mocked AWS. The function is really packed. pytest for criterion 6, with the real trigger and the real check.
- **By hand:** each rule is broken on purpose once, and a test has to fail.
- **Only with an account, so among the first tests there:** a real token holds customer and role; a user is refused when changing the customer's number; a new user in live can set up the second factor; a blocked user gets no new token.
- **Bench:** not needed.

## Results

On 1 Jan 2027, on a Windows PC, with no AWS login and no `aws` command in reach:

- **`check.sh`:** passes, 23 tests, nine of them new.
- **Broken on purpose:** 39 faults in the Terraform files, the outputs and the names in `auth.py`, one at a time in a copy, and each made a test fail. Among them: the customer's number on the list, no list, an empty list, a second app client, self-registration, recovery by email, no second factor in live, a token of 24 hours, a missing or misspelt group, any pool may call the trigger, and more rights for it. Four faults in the trigger itself made the pytest test fail.
- **Backend:** 845 passed, 366 skipped (they need PostgreSQL, which was not used), 96 % line coverage.
- **Size:** more than the planned 250 lines, mostly tests and documents. `cognito.tf` has about 180.

## Out of scope

The login page, the dashboard, other backend changes, network, safes, containers and `.github/`. Limits per plant or tank for a user. A screen for managing users.

## Open questions

None.

## PR checklist notes

Branch `feature/S-199-user-login`, title `feat(dashboard): add the user login as code (S-199)`, `Closes #421`. No `safety` label. S-198 changes the same status files; whichever is merged second takes `develop` in first. No merge and no auto-merge by the agent.

## Sources

Read on 1 Jan 2027.

- **Who may change a field:** [CreateUserPoolClient](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_CreateUserPoolClient.html), [user fields](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-attributes.html)
- **Second factor and recovery:** [MFA](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-mfa.html), [authenticator app](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-mfa-totp.html), [passwords](https://docs.aws.amazon.com/cognito/latest/developerguide/managing-users-passwords.html), [AdminSetUserPassword](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_AdminSetUserPassword.html), [AdminResetUserPassword](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_AdminResetUserPassword.html)
- **Trigger:** [pre token generation](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-lambda-pre-token-generation.html), [Python versions of Lambda](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html) (3.12 until October 2028)
- **Terraform provider 6.75.0:** [user pool](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/cognito_user_pool), [app client](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/cognito_user_pool_client), [permission](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/lambda_permission). **Archive provider:** [archive_file](https://registry.terraform.io/providers/hashicorp/archive/2.8.1/docs/data-sources/file)
