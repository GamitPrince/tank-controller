# S-180: Index the scans by device and time

- **Story ID:** S-180 (issue #385, label `story`). Points: 2.
- **Status:** approved by the tech lead on 29 Dec 2026, with the normal index build. Done; see Results
- **Component:** backend (`backend/`), title scope `dashboard` (S-066 [Confirm] 1)
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed.

## Goal

Keep storing and reading fast as scans pile up. `scan_records` has no index on its time, so the database reads through all of a device's scans to find the newest one, or to count today's. S-179 measured this with 90 days of scans for one device:

| Question | Without the index | With it |
|---|---|---|
| Storing one message | 3,282 ms | 87 ms |
| `/latest` | 2,038 ms | 41 ms |
| Daily limit check | 842 ms | 7 ms |

A device sends a message every 5 seconds, so without the index one worker cannot keep up with two such devices.

## Phase check

Phase 1, read-only for plant data. A database change only. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-179, recommendation 1:** add this index. It is needed on any database.
- **S-068:** the tables change only through Alembic migrations, and a merged migration is never edited.
- Scans are kept forever today (S-124 trims readings, not scans), so the table only grows.

## Design

One ordinary index, `ix_scan_records_device_time`, on `scan_records (device_id, unix_time_s)`. It is made by migration `0013` and declared in the model `ScanRow`. No query changes: the three slow ones already ask by device and time.

Scans without a known time (`unix_time_s` empty) are in the index too. They are few, and leaving them out would make the index harder to use for no real saving.

### Built with a short write block

The migration uses the normal `CREATE INDEX`. It lets others read the table but blocks writing until it is done. The other way is `CREATE INDEX CONCURRENTLY`.

| | Normal (proposed) | `CONCURRENTLY` |
|---|---|---|
| Writes while building | Wait: about 9 s for one device with 90 days of scans (S-179) | Go on |
| If it fails | Nothing is left; the migration is undone as a whole | An invalid index is left and must be dropped by hand |
| Inside the migration's transaction | Yes | Not possible; it needs a step outside it |

Nothing is deployed, so the first real database gets this index while the table is still empty, and the block does not matter.

If a large database without this index ever exists, the index can be built by hand with `CONCURRENTLY`, checked to be valid, and the migration marked as done with `alembic stamp 0013`. The migration does **not** use `IF NOT EXISTS`, because that would also accept an invalid or different index of the same name. The migration's own text says this.

## Files to create or change

| File | Change |
|---|---|
| `backend/migrations/versions/0013_scan_time_index.py` (new) | Makes the index; the way back drops it |
| `backend/tankapi/db.py` | The same index in `ScanRow` |
| `backend/tests/test_db_migrations.py` | The tests below |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | Status refresh; the row of S-179 becomes Done (#383, PR #384) |
| This spec | New, later with the results |

## Interfaces touched

None. No endpoint and no OpenAPI change.

## Acceptance criteria

1. After `alembic upgrade head`, the index exists on `device_id`, `unix_time_s`, in that order, on SQLite and on PostgreSQL. One step down removes it and keeps the scans.
2. The models and the migrations still match on both databases.
3. No migration from `0001` to `0012` is changed.
4. With 90 days of scans for one device on local PostgreSQL, storing one message, `/latest` and the daily limit check are measured before and after on the same data. All three are much faster, and the database's plan shows that the index is used.
5. The build time and the size of the index are recorded.
6. The backend component passes with at least 80 % coverage, and the PostgreSQL tests pass locally and in CI.

## Test plan

- **Automatic:** the index's columns after the upgrade, its absence after one step down, and scans stored before each step still there. The existing check that models and migrations match covers criterion 2.
- **Runs:** `bash scripts/ci/run-component.sh backend`, without and with `TANKAPI_TEST_DATABASE_URL`.
- **Measuring:** `backend/bench/tiger_measure.py` on a throwaway local database made for this story and dropped afterwards. One simulator hour goes through ingest and is copied back to 90 days of scans with `--scans-only`. Then: measure at `0012`, upgrade to `0013`, measure again. Storing uses new messages each time. No test suite runs at the same time.
- **When:** after 05:30 Indian time, because of the fault noted under Out of scope.
- **Bench or simulator device:** not needed; nothing on the board changes.

## Results

Measured on 29 Dec 2026 on the development PC: PostgreSQL 18.6, TimescaleDB 2.30.0, one simulator device with 7,776,000 scans (90 days), no test suite running. Typical time in milliseconds, before and after on the same data. The database was dropped afterwards.

| Question | At `0012` | At `0013` | Runs |
|---|---|---|---|
| Storing one message (5 scans) | 2,339 | 105 | 21 new messages each, average |
| `/latest` | 832 | 43 | 10, median |
| Daily limit check | 920 | 11 | 10, median |
| Readings, 1 hour | 4,447 | 145 | 10, median |
| Alarms, 1 day | 4 | 4 | 10, median |

- **The index is used.** For the newest scan and for today's count, the plan changes from reading the whole table (about 194,000 pages) to `Index Scan using ix_scan_records_device_time` (4 pages and about 1,400 pages).
- **Build:** the whole `alembic upgrade 0013` took 13 seconds, start of the program included.
- **Size:** 245 MB, 32 bytes per scan, about 2.7 MB per device and day.
- The "before" times differ from S-179's because the test suite ran during those. The per-minute history is left out: its summaries were not calculated in this database, so its times mean nothing here.
- The daily limit check still counts every scan of the day, so it takes longer towards the end of a day. It ran here with 47,000 scans of that day.

**Tests:** 982 passed and 1 skipped on SQLite and local PostgreSQL together, 97 % line coverage. The run without `TANKAPI_TEST_DATABASE_URL` passed too.

## Out of scope

- Storing each reading once, and compression (S-181 and up)
- Anything on Tiger Cloud or AWS
- **A fault noticed in `backend/tankapi/limits.py`:** the daily limit check takes the computer's local date and treats it as UTC. On a machine set to Indian time it counts nothing from 00:00 to 05:30. A server set to UTC is not affected. It needs a story of its own.

## Open questions [Confirm]

1. **Normal build with a short write block.** Approved by the tech lead on 29 Dec 2026.

## PR checklist notes

Branch `feature/S-180-scan-time-index`, title `perf(dashboard): index the scans by device and time (S-180)`, `Closes #385`. No `safety` label. No merge and no auto-merge by the agent.
