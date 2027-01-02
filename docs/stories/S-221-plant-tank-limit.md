# S-221: A user can be limited to some plants or tanks

- **Story ID:** S-221 (issue #465). Points: 3
- **Status:** built on 2 Jan 2027; in review
- **Component:** backend (`backend/`), the login trigger (`infrastructure/cognito/`) and the dashboard's reading of the token (`dashboard/src/auth/claims.ts`), title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/`, `.github/` and the Terraform files are not changed

## Goal

An operator or a maintenance user can be held to certain plants or tanks of their customer. The backend enforces it on every `/v1` request. Until now every user sees the whole customer.

## Phase check

Phase 1, read-only. Nothing is sent to a device. Nothing is deployed, no AWS account is touched, and there is no real user yet.

## Decisions already made

- **ADR-0008 decision 3:** a user "may be limited to specific plants or tanks"; the limit travels in the login token, and the backend checks it on every request. The browser is never trusted.
- **ADR-0008 decision 3, roles:** the role says what a user may **do**, the limit says **where**.
- **S-076:** our own staff (`service`) belong to no customer. They stay unlimited, and each of their requests is recorded.
- **S-078:** what a user may not see answers exactly like something that does not exist.

### Decided by the tech lead on 2 Jan 2027, before coding

1. **How a limit is written:** as the documents have it. ADR-0008 says "plants or tanks", so a limit may name either or both.
2. **Who can be limited:** operators and maintenance. **An admin is never limited.** An admin whose token carries a limit is refused completely until it is removed.
3. **Claiming devices:** only admins claim, so a limited user never does.
4. **No limit must be said:** the field holds `all`. A missing field gives no access. In Cognito, saving a field blank deletes it, and AWS does not document whether users can delete a field of their own; so a lost limit must never open the whole customer.

## The limit

The claim `custom:access_limit` in the access token, text:

| Value | Meaning |
|---|---|
| `all` | The whole customer |
| `plants:3,7` | Everything in plants 3 and 7, also tanks added there later |
| `tanks:12` | Tank 12 only |
| `plants:3,7 tanks:12` | Both together |
| Missing, blank, or anything else | **403 on every `/v1` request**; the reason is logged |

The numbers are our database numbers, written like the customer's. Plants come before tanks, with one space between, and no other spaces.

- **The customer still counts.** A limit only takes away: naming another customer's plant or tank opens nothing.
- **A number that does not exist** opens nothing. The rest of the same limit still works. A limit of unknown numbers only shows an empty plant list and nothing else.
- **A changed limit** counts from the next token on, so within an hour, like a changed role.

## What a limited user gets

| Request | Inside | Outside |
|---|---|---|
| `GET /plants` | The plants in the limit with all tanks; of another plant only the tanks named | Left out |
| `GET /devices/{id}/readings`, `/latest` | The time the device was on a tank inside the limit | 404 |
| `GET /tanks/{id}/...` (alarms, change log, level history, minutes, thresholds, level configuration) | As before | 404 |
| `POST /alarms/{id}/acknowledgement` | As before | 404 |
| `GET /tanks/{id}/limits` | As before | 403, as for another customer's tank |
| `GET /plants/{id}/limits` | If the **plant** is in the limit | 403, also when only a tank of it is |
| Claims and every change of settings or limits | 403: admins only | 403 |

**The change log of a tank** leaves out the changes of its plant's limits for a user who has the tank but not the plant. A device's move still names the tank it came from or went to, by its number only: the log would otherwise not say where the device went.

## Files to create or change

| File | Change |
|---|---|
| `backend/tankapi/auth.py` | Reads the claim; `Caller.limit` has no default, so no code can forget it |
| `backend/tankapi/ownership.py` | One rule for plants and tanks, `tanks_seen_by`, `plants_seen_by`; `windows_on` for devices |
| `backend/tankapi/alarm_history.py`, `readings.py`, `plants.py`, `limits_edit.py`, `config_change_history.py` | Use it |
| `infrastructure/cognito/pre_token_trigger.py` | Copies the field into the access token |
| `dashboard/src/auth/claims.ts` | The same rule: no usable limit, no pages |
| `backend/tests/test_access_limit.py` (new), `access_tokens.py`, `test_auth.py`, `test_login_token.py`, `test_claim.py`, `test_trim.py`, `backend/bench/tiger_measure.py`, `dashboard/src/auth/claims.test.ts`, `session.test.ts`, `dashboard/src/test/fakeCognito.ts` | Tests |
| `backend/README.md`, `infrastructure/README.md`, `AGENTS.md`, `PROJECT-STATUS.md`, `CHANGELOG.md`, `docs/stories/README.md` | This story |

`reading_minutes.py` is left to S-219. It is protected through `tank_visible`.

## Interfaces touched

None in `interfaces/`. No endpoint is added and no answer changes its form. No migration, no database right, no setting.

## Acceptance criteria

1. Every `/v1` endpoint is tested for a limited user inside and outside the limit. A new endpoint without such a case makes a test fail.
2. A plant limit covers all tanks of the plant, a tank limit that tank only, and both add up.
3. A limit that is missing, blank or unreadable, or an admin's limit, gets 403.
4. A limit that names another customer's or an unknown plant or tank opens nothing.
5. Of a device that moved, a limited user sees only its time on tanks inside the limit.
6. Users with `all` and our own staff get what they got before.
7. The trigger passes on whatever is in the field; it never turns a limit into `all`.
8. Each rule, broken on purpose, makes a test fail. Coverage at least 80 %.

## Test plan

pytest on SQLite and PostgreSQL; the dashboard's Vitest tests. No bench test.

## Results

On 2 Jan 2027, on a Windows PC, on SQLite.

| Check | Result |
|---|---|
| All backend tests in four parts, and lint | Passed except three cases of the new test file, which sent the per-minute endpoint the wrong parameters; corrected and run again, passed. Coverage 98 % |
| 17 rules broken on purpose, one at a time | A test failed each time |
| All dashboard tests, type check and lint | 419 passed |

**Not run on this PC:** the PostgreSQL tests, because other sessions share the test database, and the check of the Terraform files. CI runs both.

## Out of scope

- **The field in the user pool, in a story of its own after this one.** It is the only way to give a user a limit, so a limit cannot exist before it is enforced. **Until then no customer's user gets in:** the Terraform files must not be applied with this backend before that story.
- User administration, where a customer's admin sets the limits.
- Showing the limit in the dashboard. It gets only what the user may see.

## The roles that the tech lead described on 2 Jan 2027

Asked whether a limit belongs to the role or to the user, the tech lead gave an example: a company admin appoints plant managers; a plant manager sees all tanks of the plant and appoints area supervisors; an area supervisor sees the tanks of the area and appoints operators and technicians; an operator sees the tanks assigned to them; a technician checks the tanks that the supervisor gives them.

- **For this story:** tanks are assigned to a person, so the limit stays with each user, as built.
- **Not built here:** these roles, areas inside a plant, and who may appoint whom. ADR-0008 has the roles operator, maintenance, admin and service and no technician role, so this needs an amendment and stories of its own, which the tech lead has not ordered yet.

## PR checklist notes

Branch `feature/S-221-plant-tank-limit`, title `feat(dashboard): limit a user to some plants or tanks (S-221)`, label `story`. No `safety` label. No merge and no auto-merge by the agent.
