# S-182: Give each stored sample its full data

- **Story ID:** S-182 (issue #388, label `story`). Points: 3.
- **Status:** design approved by the tech lead with S-181 on 30 Dec 2026; this is step 1 of its 6
- **Component:** backend (`backend/`), title scope `dashboard` (S-066 [Confirm] 1)
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed.

## Goal

A row of `reading_samples` holds everything about its reading, so that S-183 can read from this table alone. After this story readings are still stored twice, and no endpoint answer changes.

## Phase check

Phase 1, read-only for plant data. Only how the cloud stores readings changes. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-181:** the columns, the primary key, the checks, and changing the table in place so that `reading_minutes` keeps its minutes.
- **S-068:** the tables change only through Alembic migrations, and a merged migration is never edited.
- **S-104:** the backend's role has only SELECT and INSERT on this table.
- **AGENTS.md section 7:** a missing value is never replaced by an invented one.

## Design

### Migration 0014

| | Change on `reading_samples` |
|---|---|
| New columns | `age_ms`, `boot_id`, `sequence`, `signal_list_version`; all required |
| Existing rows | `age_ms` comes from `readings`, the other three from `scan_records` |
| Primary key | `(device_id, signal_id, t, sequence, boot_id, position)` |
| Goes | `scan_record_id` with its foreign key, and the index `ix_reading_samples_device_signal_t` |
| New checks | The value rule of `readings`, and "not negative" for `position`, `signal_id`, `age_ms`, `sequence` and `signal_list_version` |

On PostgreSQL the table is altered in place, so the hypertable, its policies, its rights and the minutes stay. SQLite cannot alter a key, so Alembic copies the table there.

The way back finds `scan_record_id` again by device, boot ID and sequence, which are unique in `scan_records`.

### When a row cannot be filled in

The old trim (S-124) deletes archived `readings` after 90 days, and TimescaleDB drops samples only by whole days. So a sample just over 90 days old may have no reading left, and its `age_ms` is lost. The migration then **stops before it changes anything** and says how many rows are affected. It does not invent an age and does not delete the rows by itself. The way back does the same for a sample whose scan is gone. S-181 has the same rule for migration 0015.

No real data exists, so this cannot happen today.

### Write block

The migration rewrites every row and blocks the table while it runs. Nothing is deployed, so the first real database gets it while the table is empty.

### Code

- `db.py`: `SampleRow` gets the new columns and loses `scan_record_id`. `ScanRow.samples` goes, because nothing links the tables any more.
- `store.py`: writes the full sample rows next to the scan, in the same transaction.
- `bench/tiger_measure.py`: its `fill` step writes the new columns.
- `trim.py`: no change. It only deletes from `readings`.

## Files to create or change

| File | Change |
|---|---|
| `backend/migrations/versions/0014_complete_samples.py` (new) | As above |
| `backend/tankapi/db.py`, `backend/tankapi/store.py`, `backend/bench/tiger_measure.py` | As above |
| `backend/tests/test_complete_samples.py` (new) | The migration with rows in the tables, and the rules |
| `backend/tests/test_reading_samples.py`, `test_backend_role.py`, `test_db_migrations.py` | The full row from the store, no change by the role, the key in the rendered SQL |
| `backend/README.md` | What a sample holds |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | Status refresh; the row of S-181 becomes Done (#387, PR #394) |
| This spec | New, later with the results |

## Interfaces touched

None. No endpoint and no OpenAPI change.

## Acceptance criteria

1. The migration runs up, down and up again on SQLite and on TimescaleDB with rows in the tables. No row is lost, and the filled-in values equal those in `readings` and `scan_records`.
2. After it, the primary key has the columns above in that order; `scan_record_id`, its foreign key and the separate index are gone. One step down brings them back.
3. Every minute in `reading_minutes` is the same before and after, also a minute whose samples were already dropped, and also after the refresh policy has run again.
4. The migration stops without a change, in both directions, when a row cannot be filled in.
5. The database refuses a fault with a value, a good reading without one, a reading with two values, a negative number, and the same row twice.
6. The store writes every column of a sample for scans with a known time.
7. The role `tankapi_backend` still has exactly SELECT and INSERT on the table, also when it had them before the migration.
8. Migrations 0001 to 0013 are unchanged, and the models match the migrated tables.
9. The backend component passes with at least 80 % coverage, without and with `TANKAPI_TEST_DATABASE_URL`.

## Test plan

- **Runs:** `PYTHON=python bash scripts/ci/run-component.sh backend`, without and with `TANKAPI_TEST_DATABASE_URL`, then CI. The full PostgreSQL run is done on the final code.
- **Test data:** made up in the tests, and the simulator's batch. No bench test; nothing on the board changes.

## Results

30 Dec 2026, on the development PC with PostgreSQL 18.6 and TimescaleDB 2.30.0, on the final code:

| Run | Result | Line coverage |
|---|---|---|
| Without `TANKAPI_TEST_DATABASE_URL` | 741 passed, 257 skipped | 97.1 % |
| With it | 997 passed, 1 skipped | 97.1 % |

- The minutes were the same after going up, down and up again, with the refresh policy run after each step. One of them was 100 days old and its samples were already dropped.
- The change is about 400 added lines of code, 270 of them tests, so it is over the 300 that S-181 aimed for. Splitting the migration from its tests or from the store would leave a step that does not work.
- Not tried: a large table, and Tiger Cloud. The migration's running time on a big table is not measured.

## Out of scope

- Reading from this table alone (S-183), and removing or renaming `readings` (S-184)
- Compression and 6-hour slices (S-185)
- The new trim, the end of the 90-day policy, and `ON CONFLICT DO NOTHING` (S-186)
- Measuring again (S-187); no Tiger Cloud run

## Open questions [Confirm]

1. **Stop when a row cannot be filled in**, as described above. S-181 does not name this case for 0014; it follows its rule for 0015.

## PR checklist notes

Branch `feature/S-182-complete-samples`, title `feat(dashboard): give each stored sample its full data (S-182)`, `Closes #388`. No `safety` label. No merge and no auto-merge by the agent.
