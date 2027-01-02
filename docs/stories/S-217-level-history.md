# S-217: Level % and volume of a tank over a period

- Story ID: S-217 (issue #457). Component: backend (`backend/`). Review flag: one collaborator other than the author. No safety path, no migration, no new dependency. Prepares P1-23 (trends, CSV).

## Goal
Level % and volume of a tank over a chosen period, computed from the stored radar readings.

## Phase check
Phase 1, read-only. Computed on read and never stored; nothing is sent to a device; no AWS.

## Decisions already made
- ADR-0004 decision 10, ADR-0007 decisions 5 and 9: computed in the cloud; per-second readings 90 days, minutes forever; every figure names its calculation version. ADR-0008: quality flag on every value.
- S-082 (`compute_level`), S-086 (the configuration in force at the time), S-100 (`reading_minutes`, good samples only), S-078 (customer scoping).
- Tech lead, 2 Jan 2027: a minute shows the figures of its **average, minimum and maximum** with its good and total sample counts; the **caller chooses** the resolution (`second` or `minute`).

## Endpoint
`GET /v1/tanks/{tank_id}/level/history?from=&to=&resolution=second|minute` (Unix seconds, `[from, to)`, oldest first), in `backend/tankapi/level_history.py`.

## Acceptance criteria
- The answer names the resolution and the calculation version; each point its `t`, device, quality, status and table version. Figures only when `status` is `ok`, otherwise null with the reason (`fault`, `out_of_range`, `stale`, `unconfigured`).
- Each point uses the configuration in force at its `t` (a minute: at its start).
- Nothing stored means no point: nothing is filled, carried over or interpolated.
- `second`: at most 3600 s and 3600 points per request (else 422). A reading older at scan time than the stale rule allows (S-083) is `stale`.
- `minute`: at most 31 days, 1440 points a page; `next_from` says where to go on, always between two minutes. A minute with no good sample, or with a minimum or maximum outside 4 to 20 mA, has no figures. The average is rounded to the nearest microamp.
- Only readings of a device's time on this tank; a minute only if it lies wholly in the period and the device was on the tank for all of it.
- Another customer's tank answers as an unknown one (404); overlapping assignments or configurations give 500.

## Limits to know
- A minute counts good samples only and stores no age, so an old value marked good counts.
- Volume of the average current is not the average volume where the table is not straight.
- The newest minutes appear only after the aggregate's next refresh. SQLite has no minutes.

## Test plan
pytest (`backend/tests/test_level_history.py`), SQLite with a stand-in minute table, and one test on the real TimescaleDB aggregate (runs in CI).

## Files to create or change
`level_history.py` (new), `level_config.py` (`level_configs_between`), `main.py`, the test, `backend/README.md`, `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md`.

## Out of scope
CSV and PDF (P1-23), charts, choosing the resolution automatically, mass, pressure level (signal 1002), the settings edit routes.

## Open questions
1. `[Confirm]` The limits above (3600 s; 31 days; 1440 a page).
2. `[Confirm]` A configuration for another calculation version counts as none, as in S-086.
3. `[Confirm]` A configuration that changes inside a minute: the one at the minute's start is used.
