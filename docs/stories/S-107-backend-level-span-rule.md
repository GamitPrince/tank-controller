# S-107: Refuse a level configuration outside the 4-20 mA span rule

- Story ID: S-107 (issue #219).
- Epic: cloud, the cloud half of P1-04. Points: 1. Priority: Must. Component: backend (`backend/`). Review flag: one collaborator other than the author. Not a safety path; no migration, no dependency, no `interfaces/` change.

## Goal
Stop a tank level configuration being entered whose transducer range does not span the whole tank. The tech lead decided on 30 Nov 2026 that 4 mA is 0 mm and 20 mA the tank's full height on **every** tank, not merely the usual case (recorded in S-106). Until now S-103's endpoint took any rising range, so a configuration that silently misreports every level could be entered.

## Phase check
Phase 1, read-only for plant data. One more check on an existing admin endpoint; nothing is sent to a device, no new endpoint, no stored value changes and no AWS resource (ADR-0007's three gates still hold).

## Decisions already made
- **Tech lead, 30 Nov 2026 (S-106):** `range_low_mm` is 0 and `range_high_mm` equals `max_height_mm` on every tank.
- **ADR-0004 decision 10:** the backend computes level % and volume, so the radar sends a height, not a volume.
- **ADR-0008 decision 3:** tank settings are the admin role's; **decision 4:** every change is recorded. Both already hold for this endpoint (S-103), and a refused request writes nothing.
- **S-035:** the range stays per-tank configuration in the schema, so the two fields are kept and only their values are constrained.

## Files to create or change
- `backend/tankapi/level_config_edit.py`: the rule in `_check`, two constants and the module docstring.
- `backend/tests/test_level_config_edit.py`: the body it sends obeys the rule, and three more refused cases. `backend/tests/test_level_config.py`: one comment on the stored span.
- This spec, `docs/stories/README.md`, `CHANGELOG.md`.

## Interfaces touched
`interfaces/` is not changed. The OpenAPI document is unchanged: the request and response models are the same, and a request breaking the rule gets the existing `422` with a reason, like the endpoint's other refusals.

## Acceptance criteria
- `PUT /v1/tanks/{tank_id}/level-configuration` answers `422` with the reason "the range must be 0 mm at 4 mA and the tank's full height at 20 mA", and writes neither a configuration nor a change-log entry, when `range_low_mm` is not 0 or `range_high_mm` is not equal to `max_height_mm`.
- A request that obeys the rule is stored as before, with its change-log entry and (for service staff) its audit entry.
- The rule is checked before anything is written, with the endpoint's other body rules, and after the role check, so another customer's tank still answers `404`.
- A **stored** configuration is unchanged by this story: `level_config.py` and `StrappingTable` still read it as it stands, so a figure already computed never turns into an error.

## Test plan
pytest, in GitHub CI (`backend` job, 80% line-coverage gate) and locally on Windows. `test_level_config_edit.py` is marked `postgres`, so these cases run only with `TANKAPI_TEST_DATABASE_URL` set (S-098); CI skips them, as it skips every Postgres test. Cases: a range starting above 0, a range ending below the full height, and a full height above the range's end are each refused with nothing written; the happy path, the change log, the audit entry, the version numbering and the 403/404/409 cases still pass with a conforming body. No bench test: nothing touches hardware.

## Out of scope
- Checking the rule again when a configuration is **read** (`StrappingTable`, `level_config.py`): see `[Confirm]` 1.
- Any firmware change, including the exact 3.6 and 21.0 mA fault boundary recorded in S-082's spec.
- The radar's own settings at commissioning (S-106 lists them; the EE checks them).
- Any check that the strapping points cover the full height, retention, the dashboard, and any AWS resource.

## Open questions
1. `[Confirm]` The rule is enforced only where a configuration is entered. Re-checking it on read was considered and not done: a configuration stored before the rule (the development data, and the test fixtures in `test_level_config.py`) would turn a tank's level into a server error instead of a figure, and the fix for a wrong configuration is to enter a right one. There is no production data, so nothing is migrated.
2. `[Confirm]` The range ends are compared exactly, with no tolerance: both numbers come from the same request body, and a tolerance would be an invented figure.

## PR checklist notes
No safety path, no `interfaces/` change, no migration. One approval from a collaborator other than the author. If PR #218 (S-106) merges first, `docs/stories/README.md` and `CHANGELOG.md` conflict; fix it by merging `develop` into this branch, with no rebase and no force-push.
