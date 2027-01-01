# S-209: Claims and limits are recorded, and the device limit counts

- **Story ID:** S-209 (issue #442). Points: 3
- **Status:** approved by the tech lead on 1 Jan 2027, the pull request included. Built
- **Component:** backend (`backend/`), title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed

## Goal

Every device claim and move, and every change of a plant's or tank's limits, leaves a record of who did it, when, and the values before and after. `max_devices`, saved since S-120 but never checked, is checked at a claim. S-203 named both gaps; both must be closed before the first customer.

## Phase check

Phase 1, read-only for plant data. Rows in our own database only; nothing is sent to a device. Nothing is deployed and there is no customer yet.

## Decisions already made

- **ADR-0008 decision 4:** device claims and moves and settings changes are recorded with who, what, when and the value before and after, in an append-only table, in the same step as the change.
- **S-101:** `config_changes` is that table for a tank's settings, append-only by triggers.
- **S-203:** only the customer's admin claims and sets limits; another customer's device gets 403.
- **S-120:** 10,000 devices where no limit is set.

## Design

### Where the records go

| Way | For | Against |
|---|---|---|
| **Extend `config_changes` (taken)** | One log and one endpoint; the triggers and the rights are there | `tank_id` may now be empty, because a plant's limits have no tank |
| A new table for claims and limits | The old table stays as it is | A second log with its own triggers, rights and endpoint |
| `audit_entries` | It is in the daily copy | It records requests of our own staff and has no place for values (S-101, question 5) |

Migration 0019 adds `plant_id` and two kinds. A row has a tank or a plant, never both, and a plant only with `limits`.

| `kind` | Row IDs | `before` and `after` |
|---|---|---|
| `device_assignment` | The closed and the new assignment | Device and tank. No `before` for a device that was on no tank |
| `limits` | The plant or tank | The two limits. No `before` while the defaults applied |

- **Nothing is recorded when nothing changed:** the same claim or the same limits again.
- **A refused claim is not recorded.** The ADR names failed logins, but of claims only claims and moves.
- **If the record cannot be written, the change does not happen.** Both are in one transaction.

### Who sees what

`GET /v1/tanks/{tank_id}/config-changes` now also shows devices that came to the tank or left it, and the limits of the tank and of its plant. Each change has a new field `plant_id`, set for the plant's limits only. A move is stored once and shown at both tanks.

A move is always within one customer (S-203). A device that another customer gave up is claimed without a `before`, so neither customer sees the other's tank.

### The device limit

- **Refused with 409** and, for example, `the plant is full: device limit 5`. S-120 names 429 for the daily records only. 429 means "try again later", and waiting does not help here.
- **A move** counts for the new tank. It counts for the plant only if the device comes from another plant.
- **A limit below the present number** changes nothing for the devices there. They can still move within the plant.
- **Two claims at the same time:** a claim locks the plant's row, then reads and counts, so the second one waits and sees the first. The right to do this is there already. SQLite, used only in tests, has no such lock.
- **A double click** on a new device now gives 200 twice, because the second claim waits. Two claims for different plants still give one 200 and one 409.

## Files to create or change

| File | Change |
|---|---|
| `backend/migrations/versions/0019_claims_and_limits_log.py` (new) | The table, up and down |
| `backend/tankapi/claim.py`, `limits.py`, `limits_edit.py` | Record, lock and count |
| `backend/tankapi/db.py`, `settings_edit.py`, `config_change_history.py` | The new column and kinds |
| `backend/sql/backend-role-grants.sql` | A comment only: no right is missing and none is added |
| `backend/tests/test_claims_and_limits_log.py` (new) and four existing test files | The rules above |
| `backend/README.md`, `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story |

## Interfaces touched

None in `interfaces/`. The history endpoint gets `plant_id` and two kinds; a claim can answer 409 for a full plant or tank. **An existing database needs the database step (S-197).** Going back from 0019 stops once a claim or a limit is recorded, because the old table has no place for it.

## Acceptance criteria

1. A claim, a move and a change of limits each give one record with subject, role, server time and both values; repeating one gives none.
2. Without the record, neither the claim nor the limits are saved.
3. A customer sees only its own entries, also for a device that changed customers.
4. A claim beyond the limit of a tank or plant is refused; a move within the plant, and devices already there, are not.
5. Of two claims at the same time for the last place, one is refused.
6. The migration goes up, down and up with data, and the log stays append-only on both databases.
7. All of it works as the restricted role, whose rights do not change.
8. Each new rule, broken on purpose, makes a test fail. Coverage at least 80 %.

## Test plan

pytest on SQLite, and on the local PostgreSQL 18 with TimescaleDB as `tankai_dev`, where the tests switch to the restricted role. The tests of `test_migrate.py` that make roles need a superuser: they are skipped locally and run in CI. No bench test.

## Results

On 1 Jan 2027, on a Windows PC with PostgreSQL 18 and TimescaleDB.

| Check | Result |
|---|---|
| Backend component on SQLite | 882 passed, coverage 97 %, `claim.py` covered completely |
| PostgreSQL tests of claims, limits, the change log, the migrations and the role's rights, as `tankai_dev` | 160 passed, 8 skipped because they need a superuser |
| 16 rules broken on purpose, one at a time: 12 in the code, 2 locks, 2 in the migration | A test failed each time |
| All PostgreSQL tests, also those that need a superuser | In CI |

**Not shown:** the endpoints with a real login as `tankapi_app`. The tests switch to its role inside another login.

## Out of scope

- Logins in the audit trail; creating customers, plants and tanks; giving a device up; the dashboard; Terraform.
- **The daily write-once copy holds `audit_entries` only.** ADR-0008 decision 4 wants each day's entries in it, so `config_changes` is missing, and `alarm_acknowledgements` too. About 80 lines with tests in `audit_copy.py`: one more object per table and day, without a change to Terraform if the names still start with `audit-`. Needed before live.

## Open questions

1. `[Confirm]` Should a refused claim of another customer's device be recorded? The ADR does not say. Built: no.
2. `[Confirm]` 409 for a full plant or tank, as above.

## PR checklist notes

Branch `feature/S-209-audit-claims-limits`, title `feat(dashboard): record claims and limits (S-209)`, label `story`. No `safety` label. No merge and no auto-merge by the agent.
