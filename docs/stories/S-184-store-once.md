# S-184: Store each reading once

- **Story ID:** S-184 (issue #390, label `story`). Points: 3.
- **Status:** design approved by the tech lead with S-181 on 30 Dec 2026; this is step 3 of its 6
- **Component:** backend (`backend/`), title scope `dashboard` (S-066 [Confirm] 1)
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed.

## Goal

Each reading is stored exactly once: in `reading_samples` when its scan's time is known, in `untimed_readings` when it is not.

## Phase check

Phase 1, read-only for plant data. Only how the cloud stores readings changes. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-181:** the two tables, the rename, the check before anything is removed, and the end of the old trim.
- **S-040, S-072:** a scan without a known time is never given its arrival time. It is counted, not placed.
- **S-070:** one message is stored in one transaction, and a scan that is already stored is skipped.
- **S-104:** the backend's role has only SELECT and INSERT on the tables of readings.
- Migrations 0001 to 0014 are frozen.

## Design

### Migration 0015

Up:

1. Every reading of a scan with a known time must be in `reading_samples` with the same content: the device, boot ID, sequence, time and signal list version of its scan, and its own position, signal, quality, age and value. **If one is missing or different, the migration stops before it changes anything** and says how many.
2. The readings of those scans are removed from `readings`.
3. The table is renamed `untimed_readings`, and its constraints with it.

Down: the constraints and the table get their old names, and the readings with a known time are copied back from `reading_samples`. A sample that TimescaleDB has dropped does not return. A sample whose scan is gone stays in `reading_samples` only, because `readings` cannot hold it.

- `reading_samples` and `reading_minutes` are not changed in either direction.
- A rename keeps the rights of `tankapi_backend`. The grants script is still run after the migration, as after every one.
- The check also runs when the migration is printed as an SQL script (`alembic upgrade --sql`), as a block that raises an error.
- Stop the ingest while it runs. The old code cannot store into the renamed table.

**A database with readings older than 90 days** can hold some whose samples TimescaleDB has already dropped. There the migration stops, as S-181 asks. No real data exists. A development database is made again, or its archived readings are removed first with the old trim, which is still in the version before this story.

### Code

| Where | Change |
|---|---|
| `db.py` | `ReadingRow` becomes `UntimedReadingRow` (`untimed_readings`). `ScanRow` loses `readings` and `to_record`; only tests used the latter |
| `store.py` | After the scans of a message, its readings go in with one bulk insert per table |
| `readings.py` | The `untimed` count reads `untimed_readings` |
| `sql/backend-role-grants.sql` | The new name, still only SELECT and INSERT |
| `trim.py` | Removed with its tests and its setting |
| `bench/tiger_measure.py` | `fill` copies each table from itself, `sizes` has the new name, and `one-table` takes its rows from `reading_samples` |

### What keeps and drops data until S-186

| Data | On TimescaleDB | On SQLite, or PostgreSQL without TimescaleDB |
|---|---|---|
| Readings with a known time | **Dropped after 90 days by TimescaleDB's own policy, also when the raw archive does not hold them** | Kept |
| Untimed readings, scans, gaps, minutes | Kept | Kept |

The old trim deleted from the second copy only, and only what was archived. That copy is gone, so nothing in the database holds a reading any longer once the policy has dropped it. S-186 replaces the policy by a trim that looks at the archive first. **So nothing with real data may be deployed before S-186** (S-181).

## Files to create or change

| File | Change |
|---|---|
| `backend/migrations/versions/0015_store_once.py` (new) | As above |
| `backend/tankapi/db.py`, `store.py`, `readings.py`, `backend/sql/backend-role-grants.sql`, `backend/bench/tiger_measure.py` | As above |
| `backend/tankapi/trim.py`, `backend/tests/test_trim.py` | Removed |
| `backend/sql/backend-login.sql`, `backend/env.example`, `backend/bench/README.md` | What they say about the trim and the tables |
| `backend/tests/test_store_once.py` (new) | The migration with rows in the tables |
| `backend/tests/test_store.py`, `test_db.py`, `test_ingest.py`, `test_reading_samples.py`, `test_one_table.py`, `test_backend_role.py`, `test_bench.py`, `test_db_migrations.py` | One table per reading, and the new name |
| `backend/README.md`, `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | Status refresh; the row of S-183 becomes Done (PR #398) |
| This spec | New, later with the results |

## Interfaces touched

None. No endpoint and no OpenAPI change.

## Acceptance criteria

1. The number of readings sent equals the number stored, and each is in exactly one table, for scans with and without a known time. A duplicate adds none.
2. The migration runs up, down and up again on SQLite and TimescaleDB with rows in the tables. Going back restores every reading.
3. It stops without any change when a sample is missing or differs in any column.
4. The minutes are the same before and after, also after the refresh policy has run.
5. The fixed answers of `test_one_table.py` (S-183) are unchanged.
6. The role `tankapi_backend` has exactly SELECT and INSERT on `untimed_readings`, also when it had them before the rename.
7. The constraints carry the name of the new table, and the models match the migrated tables.
8. Migrations 0001 to 0014 are unchanged.
9. The backend component passes with at least 80 % coverage, without and with `TANKAPI_TEST_DATABASE_URL`.

## Test plan

- **Runs:** `PYTHON=python bash scripts/ci/run-component.sh backend`, without and with `TANKAPI_TEST_DATABASE_URL`, then CI. Both on the final code.
- **Test data:** made up in the tests, and the simulator's batch. No bench test; nothing on the board changes.

## Results

30 Dec 2026, on the development PC with PostgreSQL 18.6 and TimescaleDB 2.30.0, on the final code:

| Run | Result | Line coverage |
|---|---|---|
| Without `TANKAPI_TEST_DATABASE_URL` | 765 passed, 280 skipped | 97.1 % |
| With it | 1043 passed, 2 skipped | 97.1 % |

- A first run with PostgreSQL was cut off at 41 % when the session ended, with one error shown at that moment. The complete run after it had no error.
- The migration was also run as a printed SQL script on PostgreSQL, and it stopped there too when a sample was missing.
- SQLAlchemy's own bulk insert for models left out empty values and split one message into 35 statements. The store therefore inserts into the tables directly: one insert per table and message, checked by a test.
- The change is about 200 added lines of code, 103 of them the migration, and 330 lines of tests, so it is over the 300 that S-181 aimed for. About 360 lines are removed.
- Not tried: a large table, and Tiger Cloud. The migration's running time on a big table is not measured.

## Out of scope

- Compression and 6-hour slices (S-185)
- The new trim, `ON CONFLICT DO NOTHING` and the end of the 90-day policy (S-186)
- Measuring again (S-187); no Tiger Cloud run
- A scan time after the year 9999 cannot be stored; this is an older fault with a story of its own

## Open questions [Confirm]

None.

## PR checklist notes

Branch `feature/S-184-store-once`, title `perf(dashboard): store each reading once (S-184)`, `Closes #390`. No `safety` label. No merge and no auto-merge by the agent.
