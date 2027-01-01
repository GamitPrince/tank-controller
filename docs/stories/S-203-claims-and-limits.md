# S-203: The backend's login cannot save device claims and limits

- **Story ID:** S-203 (bug, issue #431). Points: 2
- **Status:** approved by the tech lead on 1 Jan 2027, the pull request included
- **Component:** backend (`backend/`), title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed

## Goal

With the login it uses in the cloud, the backend can save a device claim and the limits of a plant or tank. A claim never takes a device away from another customer.

## Phase check

Phase 1, read-only for plant data. Rows in our own database only; nothing is sent to a device. Nothing is deployed and there is no customer yet.

## The faults

1. **Missing rights, found in S-196.** `backend-role-grants.sql` opened `plants`, `tanks`, `devices` and `device_assignments` for reading only, but `claim.py` and `limits_edit.py` write to them. In the cloud both would fail. The tests ran as the owner of the tables and did not see it.
2. **A claim could take another customer's device.** `claim_device` checked that the tank is the caller's, but not who has the device. It closed the other customer's assignment and gave the device to the caller. S-119's criterion 3 asks for 403. The missing right hid this; fixing fault 1 alone would have opened it.
3. **Any role could change the limits.** The endpoints checked the customer only, so an operator could set a limit so low that the backend refuses the plant's records.

## Decisions already made

- **S-119, criterion 3:** another customer's device cannot be claimed; the answer is 403.
- **ADR-0005 decision 2:** a device is claimed once; an admin moves it.
- **ADR-0008 decision 3:** the operator sees values and acknowledges alarms, maintenance also sees device health, the admin manages the customer's settings. **S-101, open question 1,** taken over as decided by S-102: operator and maintenance only read settings and get 403. So only the admin sets limits.
- **S-104:** the role gets exactly what the code runs, by column where only some columns change.

## The new rights

| Table | Before | Now |
|---|---|---|
| `plants`, `tanks` | SELECT | and UPDATE of `limits` only |
| `devices` | SELECT | and INSERT |
| `device_assignments` | SELECT | and INSERT, UPDATE of `valid_to_unix_s` only, and its sequence |
| `customers` | SELECT | SELECT |

No DELETE, and no UPDATE on a whole table.

## What a claim does now

| The device is | Answer |
|---|---|
| unknown, or on no tank | 200, claimed |
| on the same tank already | 200, nothing changes |
| on another tank of the same customer | 200, moved: the old assignment ends when the new one starts |
| on a tank of another customer | 403 `forbidden`, nothing changes. The answer does not say whose it is |
| on no tank now, earlier on another customer's | 200. The closed assignment is not touched, so the readings of its time stay with that customer, and the new customer sees only readings from the claim on (S-078) |

**Two claims at the same time:** one wins, the other changes nothing and gets 409 `claimed at the same time; try again`; before, it got 500. The database decides this: it allows one open assignment per device. The check and the close use the same row, read in one query, so a claim that arrives in between cannot be closed by mistake. Trying again gives the normal answer from the table.

**The same customer's double click** on a new device can therefore also give one 200 and one 409. The device is claimed once.

## Files to create or change

| File | Change |
|---|---|
| `backend/sql/backend-role-grants.sql` | The rights above |
| `backend/tankapi/claim.py` | 403 for another customer's device, 409 for two at once |
| `backend/tankapi/limits_edit.py` | Only the admin sets limits |
| `backend/tests/test_backend_role.py` | The decided rights, more refusals, both endpoints as the restricted role |
| `backend/tests/test_claim.py`, `test_limits_edit.py` (new) | The rules above, on SQLite and PostgreSQL |
| `backend/README.md`, `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story |

## Interfaces touched

None in `interfaces/`. No new endpoint and no migration. `POST /v1/devices/{device_id}/claim` can answer 403 for the device and 409; `POST` of limits answers 403 for operator and maintenance. **On an existing database, run the database step (S-197) again** to set the rights.

## Acceptance criteria

1. As the restricted role on PostgreSQL: a new device is claimed, claimed again and moved, and the limits of a plant and a tank are set.
2. The role holds exactly the rights in the table, also after a second run of the file.
3. Each row of the claim table has a test.
4. Of two claims at the same time, for a new and for a known device, one gets 200 and one 409, and one assignment is open.
5. Operator, maintenance, service and another customer's admin cannot set limits; every role of the customer reads them.
6. Each new rule, broken on purpose, makes a test fail.
7. The backend component passes on SQLite and PostgreSQL, with at least 80 % coverage.

## Test plan

pytest on SQLite, and on the local PostgreSQL 18 with TimescaleDB as `tankai_dev`. There the tests switch to the restricted role. The tests of `test_migrate.py` that make roles, with a real login as the restricted user, need a superuser: they are skipped locally and run in CI. No bench test.

## Results

On 1 Jan 2027, on a Windows PC with PostgreSQL 18 and TimescaleDB.

| Check | Result |
|---|---|
| Backend component on SQLite | 868 passed, coverage 97 %, `claim.py` covered completely |
| PostgreSQL tests of claims, limits and the role's rights, as `tankai_dev` | 68 passed |
| 13 rules broken on purpose, one at a time: 5 in the code, 8 in the rights | A test failed each time |
| All PostgreSQL tests, also those that need a superuser | In CI |

**Not shown:** the endpoints with a real login as `tankapi_app`. The tests switch to its role inside another login. The first time is in the test account.

## Out of scope

- Creating customers, plants and tanks; new endpoints; migrations; Terraform; the dashboard.
- **No audit entry for a claim or a change of limits.** ADR-0008 decision 4 wants claims, moves and settings changes recorded with the person's name. Neither endpoint does it, since S-119 and S-120. It needs a migration.
- **`max_devices` is stored but never checked** when a device is claimed (S-120).
- Giving a device up. No endpoint does it; someone closes the assignment in the database by hand. An end in the future must not be written there: a claim before that moment would overlap with it, and the backend then shows the device to nobody (S-074).

## Open questions

None. May our own staff (`service`) set limits? No: only the customer's admin (tech lead, 1 Jan 2027). They get 403, as before this fix. For alarm thresholds and the level configuration, S-101 allows it.

## PR checklist notes

Branch `bugfix/S-203-claims-and-limits`, title `fix(dashboard): let the backend save claims and limits (S-203)`, label `bug`. No `safety` label. No merge and no auto-merge by the agent.
