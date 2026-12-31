# S-190: The daily limit check is slow in a large plant

- **Story ID:** S-190 (issue #404, label `bug`). Points: 2.
- **Status:** ordered by the tech lead on 31 Dec 2026, before the AWS data path
- **Component:** backend (`backend/`), title scope `dashboard` (S-066 [Confirm] 1)
- **Review flags:** one approval from a collaborator other than the author. **The backend's database role gets one new right**, see Design. Not a safety path; `interfaces/` and `.github/` are not changed.

## Goal

Checking the daily limit of a tank and a plant (S-120) takes the same short time all day and in a plant of any size.

For every message the backend counted all of today's scans of the whole plant. S-187 measured about 0.7 s for storing one message late in the day with 20 devices in one plant. Those 20 devices send 4 messages a second.

## Phase check

Phase 1, read-only for plant data. Only the backend's own counting changes. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-120 and S-188:** what is counted, and that the day starts at 00:00 UTC. Neither changes.
- **S-104 and S-181:** the backend's role never gets DELETE or TRUNCATE, and may change no stored plant data.

## Design

**A new table `daily_scan_counts`** has one row per device and UTC day with the number of scans. `store_message` adds the new scans to it in the same transaction that stores them, so the count and the scans cannot differ. The check adds up the rows of the tank's or plant's devices: one short row for each device.

- **The same answer as before.** A scan is counted on the day of its own time. A scan of unknown time and a duplicate are not counted. Only devices now on the tank count.
- **Many messages at once:** each device has its own row, so devices do not wait for each other. Two messages of the same device do, for the last moment of the transaction.
- **Migration 0018** makes the table and counts the scans that are stored already. Stop the ingest while it runs, and run `backend/sql/backend-role-grants.sql` after it, or the backend cannot store any message.
- **The trim** deletes counts older than 30 days, like the scans.

**The new right:** the backend's role may update the column `scans` of `daily_scan_counts`, and nothing else in it. It still cannot change or delete any scan, reading, gap, alarm event or audit entry.

| Other way | Why not |
|---|---|
| Keep the count in memory for a minute | Each process has its own count, the limit can be passed, and the full count still runs once a minute |
| Count only when a limit is set | The default limit applies to every tank and plant |
| A better index | S-180's index is already used; counting 1.7 million entries is what takes the time |

## Files to create or change

| File | Change |
|---|---|
| `backend/migrations/versions/0018_daily_scan_counts.py` (new) | The table, filled from the stored scans |
| `backend/tankapi/db.py`, `store.py`, `limits.py`, `sample_time.py`, `trim.py` | The model, the adding, the check, the start of a day, the deleting |
| `backend/sql/backend-role-grants.sql` | The role's rights on the new table |
| `backend/tests/test_daily_scan_counts.py` (new), `test_backend_role.py`, `test_db_migrations.py`, `test_trim.py` | The tests below |
| `backend/README.md`, `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story |
| This spec | New |

## Interfaces touched

None. No endpoint and no record changes. One migration.

## Acceptance criteria

1. The check reads no scan, only the counts.
2. Counts and stored scans always agree: over midnight, with duplicates, with scans of unknown time, after a failed message, and with 8 messages stored at a time.
3. The limits work as before; the tests of S-120 and S-188 pass unchanged.
4. The migration counts the scans already stored, and goes down and up again without losing one.
5. The role holds exactly the rights named above.
6. With 20 devices in one plant and a full day of scans, storing one message takes less than 0.1 s.
7. The backend component passes with at least 80 % coverage.

## Test plan

- **Automatic,** on SQLite and PostgreSQL with TimescaleDB: `test_daily_scan_counts.py` and the existing tests.
- **Measured** on the development PC: 20 devices in one plant with 86,400 scans each, the old and the new code on the same database, 20 runs each.
- **Bench:** not needed.

## Results

31 Dec 2026, on the development PC, on the final code.

**Speed,** 20 devices in one plant with 1,728,000 scans of one day. Typical time, slowest in brackets, 20 runs each:

| | Old code | New code |
|---|---|---|
| Limit check of the plant | 281 ms (351) | **2 ms** (5) |
| Storing one message | 341 ms (443) | **55 ms** (90) |

The old code was faster here than in S-187 (about 0.7 s), probably because the scans had just been written in one go and the table was freshly cleaned up. The migration counted the 1.7 million scans in 0.7 s, and afterwards the count and the stored scans were equal.

**Tests:**

| Run | Result | Line coverage |
|---|---|---|
| Without PostgreSQL | 796 passed, 341 skipped | 96 % |
| The PostgreSQL tests | 339 passed | 97 % together with the run above |

One old test was changed: when a deleted scan is delivered again, its row comes back until the next trim, and now the count of its day does too.

## Out of scope

- The limits, their defaults, and what happens to a refused message
- Scans of unknown time, which count towards no limit, as before

## Open questions [Confirm]

None.

## PR checklist notes

Branch `bugfix/S-190-daily-limit-count`, title `fix(dashboard): keep a running count for the daily limit (S-190)`, `Closes #404`. No `safety` label. Built on S-189, so it is merged after it, with `develop` merged in first. No merge and no auto-merge by the agent.
