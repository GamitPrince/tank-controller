# S-187: Measure the database again and amend ADR-0007

- **Story ID:** S-187 (issue #393, label `story`). Points: 1.
- **Status:** design approved by the tech lead with S-181 on 30 Dec 2026; this is the last of its 6 steps
- **Component:** backend (`backend/`), only the measuring script; the rest is documents. Title scope `dashboard` (S-066 [Confirm] 1)
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed.

## Goal

Know whether storing each reading once and compressed (S-182 to S-186) saves what S-181 predicted, so that the tech lead can decide gate 3 of ADR-0007 when Tiger's quote arrives.

## Phase check

Phase 1, read-only for plant data. Measurements with simulator data on a development PC. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-179:** the method, the prices and the cost assumptions. They are kept, so that the figures can be compared.
- **S-181:** the predictions, and acceptance criteria 3 to 10 for the steps together.
- **ADR-0007:** no paid plan; gate 3 is the tech lead's decision.
- **S-181, step 6:** Tiger Cloud's free service is used only if the tech lead agrees. This story does not connect to it.

## What is measured

PostgreSQL 18.6 and TimescaleDB 2.30.0 on the development PC, in throwaway databases of their own (`tankai_bench187...`), which are dropped at the end. Data: the simulator's batches, 23 signals each second, with random noise of up to 20 stored units, as in S-179.

| Question | How |
|---|---|
| Bytes per device and day | One device-day, each table before and after compression. Then 90 days of one device, stored as in service. The part that stays uncompressed is calculated from the slices and the measured bytes per row |
| Speed on an almost empty database and with 90 days | Storing one message, `/latest`, one hour of readings, the minutes of 1 and 31 days, the alarms of a day, the daily limit check; 50 runs each. **With all readings of the 90 days**, where S-179 had only the scans |
| Insert rate | One process and four processes, on a database with little in it; database calls per message |
| Trim | `python -m tankapi.trim` on more than 90 days of one device, then a second run. Rows and minutes counted before and after |
| Migrations 0014 to 0017 | Up and down with one device-day and with several in the tables, each step timed alone |

- The policies that run by themselves are paused while something is timed, and no test runs at the same time.
- More than about 20 GB of disk is not used without asking.

## Files to create or change

| File | Change |
|---|---|
| `docs/stories/S-187-measure-again.md` (new) | This spec, later with the results |
| `backend/bench/tiger_measure.py`, `backend/tests/test_bench.py`, `backend/bench/README.md` | `fill --pack` compresses after each day, so that 90 days fit on the disk. `fill` finds the loaded hour by its time, not by searching all readings |
| `docs/adr/ADR-0007-cloud-architecture.md` | An amendment with the result. Decisions above it are not rewritten |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | Status refresh; the row of S-186 becomes Done (PR #401) |

## Interfaces touched

None. No migration, no endpoint and no OpenAPI change.

## Acceptance criteria

1. Every figure asked for above is in this document with date, versions and method, next to S-179's figure and S-181's prediction. Where a prediction was missed, it says so.
2. The cost for 5, 100 and 1,000 devices after 1 and 5 years is calculated again with S-179's method. Every figure is marked measured, calculated or assumed.
3. S-181's criteria 3 to 10 are checked one by one, each with the test or measurement that proves it.
4. ADR-0007 has an amendment with the result. It does not say that gate 3 has passed.
5. The measuring script works with the new tables, and its tests pass.
6. A real problem is described, not fixed here.
7. The backend component passes with at least 80 % coverage, without and with `TANKAPI_TEST_DATABASE_URL`.

## Test plan

`PYTHON=python bash scripts/ci/run-component.sh backend`, without and with `TANKAPI_TEST_DATABASE_URL`, never during a measurement; then CI. No bench test: nothing on the board changes.

## Out of scope

- Any fix that a figure calls for: a story of its own
- Tiger Cloud, any account step, the quote, and gate 3 itself
- Real plant data: none exists

## Open questions [Confirm]

None before measuring.

## PR checklist notes

Branch `feature/S-187-measure-again`, title `perf(dashboard): measure the database again (S-187)`, `Closes #393`. No `safety` label. No merge and no auto-merge by the agent.
