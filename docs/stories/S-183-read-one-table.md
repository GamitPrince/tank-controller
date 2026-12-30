# S-183: Read the readings from one table

- **Story ID:** S-183 (issue #389, label `story`). Points: 3.
- **Status:** design approved by the tech lead with S-181 on 30 Dec 2026; this is step 2 of its 6
- **Component:** backend (`backend/`), title scope `dashboard` (S-066 [Confirm] 1)
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed.

## Goal

`/readings` and `/latest` read `reading_samples` alone, and alarms are judged from the decoded record. Then nothing but the count of untimed readings needs the table `readings`, and S-184 can stop writing the second copy.

## Phase check

Phase 1, read-only for plant data. Only where the cloud reads its stored readings changes. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain. The alarms are the advisory reports of S-090; how they are judged does not change.

## Decisions already made

- **S-181:** what each reader reads, and that two scans of one device in the same second are ordered by sequence.
- **S-072, S-078:** scans without a known time are left out and counted; a customer sees a scan only if its `t` lies in their ownership.
- **S-084:** the state of the device comes from its scans.
- **S-090:** only new scans are judged, in the transaction that stores them.

## Design

| Where | Change |
|---|---|
| `sample_time.py` (new) | `to_unix_s` turns a stored `t` into Unix seconds. SQLite returns it without a zone and PostgreSQL in the zone of the session; both give the same number. `range_bound` turns Unix seconds into a time to compare `t` with. A time after the year 9999 becomes the last possible one, so a very large `from` still answers with an empty list |
| `readings.py` | Points come from `reading_samples` without a join. The ownership rules apply to `t`. `untimed` is still counted in `readings` |
| `latest.py` | The newest values come from `reading_samples`. The state of the device and `last_t` still come from `scan_records` |
| `store.py` | Hands each new scan on as its row number and its decoded record |
| `alarm_events.py` | Judges that record, not `scan.readings` |
| `db.py` | `SampleRow.to_reading` |

### Other readers of `readings`

Searched for the table, `ReadingRow`, `ScanRow.readings` and `to_record`. What is left after this story:

- `trim.py` deletes from it, and `store.py` still writes it: S-184.
- `ScanRow.to_record` is used by tests only: S-184.
- `bench/tiger_measure.py` fills and measures both tables: it changes when S-184 breaks it.

`reading_minutes.py`, `limits.py`, `alarm_history.py` and `audit_copy.py` do not read it.

### What can differ in an answer

1. **Two scans in the same second**, as S-181 allows. They are ordered by sequence. Until now `/readings` put the boot ID first, and `/latest` took the scan that was stored last. If a device starts again within one second, `/latest` may therefore show the last scan before the restart until the next second.
2. **Readings older than 90 days.** TimescaleDB's own policy drops samples after 90 days without looking at the raw archive, while the old trim keeps such readings in `readings` when they are not archived. Until now `/readings` still showed those; after this story it does not. They are not deleted from `readings`. This gap closes with S-186, which drops samples only once they are archived. S-181 allows nothing with real data to be deployed before that, so no real reading is affected.
3. **The same signal twice in one scan** had no fixed order. Now the first one sent comes first, and `/latest` shows that one. Our devices never send this.

## Files to create or change

| File | Change |
|---|---|
| `backend/tankapi/sample_time.py` (new), `readings.py`, `latest.py`, `alarm_events.py`, `store.py`, `db.py` | As above |
| `backend/tests/test_one_table.py` (new) | The answers before and after, and that the old copy is not read |
| `backend/tests/test_sample_time.py` (new) | The time helper |
| `backend/README.md` | Which table answers what |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | Status refresh; the row of S-182 becomes Done (PR #397) |
| This spec | New, later with the results |

## Interfaces touched

None. No migration, no endpoint and no OpenAPI change.

## Acceptance criteria

1. For the same messages, the answers of `/readings`, `/latest` and the minutes, and the alarm events, are the same before and after. Covered: scans with and without a known time, a late scan, a duplicate, a fault without a value, a gap, and a device that changed tank.
2. Two scans in the same second come in the order of their sequence, whichever arrived first.
3. With the timed rows of `readings` deleted, `/readings` and `/latest` still give the same answers. The untimed ones are still counted.
4. An alarm is judged without reading `readings`.
5. A stored `t` gives the right Unix seconds on SQLite and PostgreSQL, also on a computer and in a database session whose clock is not UTC.
6. The backend component passes with at least 80 % coverage, without and with `TANKAPI_TEST_DATABASE_URL`.

## Test plan

- The test of criterion 1 has fixed expected answers. It is written first and run on the code before this story, then on the code after it.
- As a second check, made-up messages from a random generator go through the old and the new code, and the answers are compared. This script is not kept in the repository.
- **Runs:** `PYTHON=python bash scripts/ci/run-component.sh backend`, without and with `TANKAPI_TEST_DATABASE_URL`, then CI. The full PostgreSQL run is done on the final code. No bench test; nothing on the board changes.

## Results

30 Dec 2026, on the development PC with PostgreSQL 18.6 and TimescaleDB 2.30.0, on the final code with S-188 merged in:

| Run | Result | Line coverage |
|---|---|---|
| Without `TANKAPI_TEST_DATABASE_URL` | 759 passed, 268 skipped | 97.1 % |
| With it | 1025 passed, 2 skipped | 97.1 % |

- The fixed answers of `test_one_table.py` were the same on the code before this story, on SQLite and on TimescaleDB, the minutes included. Only the two intended cases failed there: the order within one second, and reading without the old copy.
- The second check, on SQLite: 900 random scans and gaps with late and duplicate messages. The old and the new code gave the same 2,137 answers and alarm events.
- The change is about 140 added lines of code in `tankapi/` and 320 lines of tests, so it is over the 300 that S-181 aimed for.
- Not tried: the speed on a large table, and Tiger Cloud. S-187 measures both.

## Out of scope

- Storing once, removing or renaming `readings`, the grants (S-184)
- Compression (S-185), the new trim and the end of the 90-day policy (S-186), measuring again (S-187)

## Open questions [Confirm]

None. Point 2 of "What can differ" follows from S-181's rule on deployment.

## PR checklist notes

Branch `feature/S-183-read-one-table`, title `perf(dashboard): read the readings from one table (S-183)`, `Closes #389`. No `safety` label. No merge and no auto-merge by the agent.
