# S-188: The daily record limit starts its day at the wrong time

- **Story ID:** S-188 (issue #395, label `bug`). Points: 1.
- **Status:** approved by the tech lead on 30 Dec 2026, as S-182. That number was taken by S-181's first step in the meantime, so it became S-188
- **Component:** backend (`backend/`), title scope `dashboard` (S-066 [Confirm] 1)
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed.

## Goal

The daily record limit of a plant or tank (S-120) counts from 00:00 UTC, whatever time zone the computer is set to.

Today `_today_start_unix_s()` in `backend/tankapi/limits.py` takes the computer's **local** date and then treats midnight of that date as UTC:

| Computer's time zone | Effect |
|---|---|
| UTC | None |
| Ahead of UTC, for example India | From 00:00 to 05:30 local time the day's start lies in the future. The count is zero, so **the limit does not apply** |
| Behind UTC, for example the USA | For the last hours of the local day, yesterday's records are counted too, so **messages can be refused too early** |

Nothing is deployed, so no customer is affected. On the development PC, tests that expect a count fail between 00:00 and 05:30.

## Phase check

Phase 1, read-only for plant data. Only the backend's own counting changes. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-120, acceptance criterion 6:** the counters start again at 00:00 UTC. This story makes the code do that; it decides nothing new.

## Design

`_today_start_unix_s()` takes the time from `server_now()` in `liveness.py`, the server clock that ingest uses by default, and works out the date in UTC. Its callers do not change.

All other uses of a date or clock in `backend/tankapi/` were read on 30 Dec 2026: they name UTC or use Unix time. This is the only place with the mistake.

## Files to create or change

| File | Change |
|---|---|
| `backend/tankapi/limits.py` | The day's start from the server clock, in UTC |
| `backend/tests/test_limits.py` | The tests below |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | The fault's row in `PROJECT-STATUS.md` section 4 is removed; the row of S-181 becomes Done (#387, PR #394) |
| This spec | New |

## Interfaces touched

None. No endpoint, no migration.

## Acceptance criteria

1. The day starts at 00:00 UTC whatever the computer's time zone.
2. At 19:00 UTC, when it is already the next day in India, a tank and a plant that have reached their limit are still refused.
3. One second before 00:00 UTC the old day's records count; at 00:00 UTC the count starts again at zero.
4. The new tests fail with the old code, on a computer in any time zone (three of the four cases; see Results).
5. The backend component passes with at least 80 % coverage, locally and in CI.

## Test plan

- **Automatic:** the tests replace the server clock with a fixed time, so that they do not depend on the time or the time zone of the computer. They run once against the old code, to show that they fail there.
- **Runs:** `bash scripts/ci/run-component.sh backend`, with and without `TANKAPI_TEST_DATABASE_URL`.
- **Bench or simulator:** not needed.

## Results

30 Dec 2026, on the development PC: 740 tests passed in the normal run, with 97 % line coverage, and all 246 PostgreSQL tests passed in a run of their own. Of the four new time cases, three failed with the old code. The fourth, the count that starts again at 00:00 UTC, also passed there, because the fixed time lies in the past.

## Out of scope

- Changing the limits, their defaults, or what happens to a refused message
- A day that starts at the plant's local midnight

## Open questions [Confirm]

None.

## PR checklist notes

Branch `bugfix/S-188-utc-daily-limit`, title `fix(dashboard): start the daily record limit at 00:00 UTC (S-188)`, `Closes #395`. No `safety` label. No merge and no auto-merge by the agent.
