# S-185: Compress the readings and the minutes

- **Story ID:** S-185 (issue #391, label `story`). Points: 2.
- **Status:** design approved by the tech lead with S-181 on 30 Dec 2026; this is step 4 of its 6
- **Component:** backend (`backend/`), title scope `dashboard` (S-066 [Confirm] 1)
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed.

## Goal

The readings and their per-minute summaries are stored compressed, about 3 bytes for a reading instead of 270 (S-181), and every answer stays the same.

## Phase check

Phase 1, read-only for plant data. Only how the cloud stores readings changes. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-181:** the grouping and the sorting, slices of 6 hours compressed 1 hour after they end, minutes compressed after 7 days, the refresh of the minutes still over the last 90 days.
- **S-100:** on SQLite, and on PostgreSQL without TimescaleDB, the tables stay plain.
- **S-104:** the backend's role has only SELECT and INSERT on `reading_samples`, and SELECT on `reading_minutes`.
- **S-105:** the tests pause the policies and run a policy's job by hand.
- Migrations 0001 to 0015 are frozen.

## Design

### Migration 0016

Up, only where `reading_samples` is a TimescaleDB table:

| | `reading_samples` | `reading_minutes` |
|---|---|---|
| Grouped by | `device_id, signal_id` | `device_id, signal_id` |
| Sorted by | `t, sequence` | `minute` |
| Length of a slice | 6 hours for new slices, 1 day before | 10 days, as TimescaleDB chose in 0009; not changed |
| Compressed | 1 hour after the slice ends | 7 days after the slice ends |
| The policy looks every | 15 minutes | day |

- **How often the policy looks** is set here because S-181 does not name it. TimescaleDB would look only every 3 hours, and then more than S-181's 4 hours of readings would be uncompressed on average.
- Slices that exist already keep their length. The migration compresses nothing itself; the policy's first run does.
- TimescaleDB warns that `boot_id` and `position` are in the key but neither grouped nor sorted by. That is as S-181 measured it, and harmless: the key is still enforced.

Down: the two policies go, every compressed slice is unpacked, compression is switched off, and new slices are 1 day long again. No row is lost. It needs the disk space of the uncompressed tables and blocks them while it runs, so stop the ingest first.

Printed as an SQL script (`--sql`) the migration does nothing and says so, because a script cannot ask for TimescaleDB; 0009 does the same.

### Code

No module of `tankapi` changes. TimescaleDB unpacks what a query needs and accepts rows for a compressed slice; the policy packs those later.

`bench/tiger_measure.py`: its `compress` step set a sorting of its own, `t` alone. That would now replace the sorting of migration 0016, and S-187 would measure something else than what is stored. The step only compresses the slices from now on.

### What does not change

TimescaleDB's own 90-day policy still drops readings without looking at the raw archive. **So nothing with real data may be deployed before S-186** (S-181).

## Files to create or change

| File | Change |
|---|---|
| `backend/migrations/versions/0016_compress.py` (new) | As above |
| `backend/bench/tiger_measure.py` | The `compress` step |
| `backend/tests/test_compress.py` (new) | The migration with rows, the policies, late and duplicate scans, the same answers |
| `backend/tests/test_reading_samples.py` | 6-hour slices, and four policies instead of two |
| `backend/tests/conftest.py` | Comments that count the policies |
| `backend/bench/README.md` | The database now compresses by itself |
| `backend/README.md`, `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | Status refresh; the row of S-184 becomes Done (PR #399) |
| This spec | New, later with the results |

## Interfaces touched

None. No endpoint and no OpenAPI change.

## Acceptance criteria

Every point on TimescaleDB is tested with slices that are really compressed.

1. `reading_samples` and `reading_minutes` have the settings of the table above, and the refresh of the minutes still covers 90 days.
2. The policies compress exactly the slices that ended more than 1 hour ago, and 7 days ago for the minutes.
3. A late scan in a compressed slice is found by `/readings` at once and corrects its minute, also when that minute is compressed. After the policy has packed them again, the answers are the same.
4. A duplicate message adds nothing, and the key refuses a duplicate reading in a compressed slice.
5. Storing works as `tankapi_backend`, whose rights are the same as before.
6. The answers of `/readings`, `/latest` and the minutes are the same before and after compression.
7. The migration runs up, down and up again with rows present, late ones included. Every reading and every minute is kept, also minutes whose readings were already dropped.
8. On PostgreSQL without TimescaleDB, and on SQLite, the migration runs up and down and changes nothing.
9. Migrations 0001 to 0015 are unchanged.
10. The backend component passes with at least 80 % coverage, without and with `TANKAPI_TEST_DATABASE_URL`.

## Test plan

- **Runs:** `PYTHON=python bash scripts/ci/run-component.sh backend`, without and with `TANKAPI_TEST_DATABASE_URL`, then CI. Both on the final code.
- **Test data:** made up in the tests. No bench test; nothing on the board changes.

## Results

30 Dec 2026, on the development PC with PostgreSQL 18.6 and TimescaleDB 2.30.0, on the final code:

| Run | Result | Line coverage |
|---|---|---|
| Without `TANKAPI_TEST_DATABASE_URL` | 765 passed, 288 skipped | 97.1 % |
| With it | 1051 passed, 2 skipped | 97.1 % |

- **A backlog and the policy at the same time:** tried twice for 40 seconds by hand, with three devices storing into one compressed slice while the compression and refresh jobs ran. All 322,920 and 325,450 readings were stored, without an error on the storing side; the slowest message took 0.35 s. 2 and 3 of the 36 compression runs gave up with "columnstore policy failure", because rows arrived at that moment, and a later run packed them.
- **The CI fault of pull request 396** was `more than one bgw job stat found`, raised in the test setup when it pauses the policies. It did not come back here, and 430 tries to provoke it, with four policies, did not either. Its cause is not proven. There are now four policies instead of two, so it may come more often in CI.
- The change is about 90 lines of code for the migration and 280 lines of tests.
- Not tried: a large table, TimescaleDB 2.32 on Tiger Cloud, and the time and disk space the way back needs with 90 days of readings. Sizes are measured in S-187.

## Out of scope

- Removing the 90-day policy, the new trim, `ON CONFLICT DO NOTHING` and the new indexes (S-186)
- Measuring size and cost again, and any Tiger Cloud run (S-187)

## Open questions [Confirm]

None.

## PR checklist notes

Branch `feature/S-185-compress-readings`, title `perf(dashboard): compress the readings and the minutes (S-185)`, `Closes #391`. No `safety` label. No merge and no auto-merge by the agent.
