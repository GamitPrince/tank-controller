# S-186: Delete old readings and scans only once archived

- **Story ID:** S-186 (issue #392, label `story`). Points: 3.
- **Status:** design approved by the tech lead with S-181 on 30 Dec 2026; this is step 5 of its 6
- **Component:** backend (`backend/`), title scope `dashboard` (S-066 [Confirm] 1)
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed.

## Goal

Old readings and scans leave the database only when the raw archive holds them, and no per-minute summary is ever lost.

## Phase check

Phase 1, read-only for plant data. Only how long the cloud keeps readings changes. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **ADR-0007 decision 5:** raw archive and minutes forever, per-second readings 90 days, dropped only once the raw archive holds the originals.
- **S-181:** the three limits, what is kept longer, the refusal, the two indexes and `ON CONFLICT DO NOTHING`.
- **S-104, S-124:** the backend's role never gets DELETE. The trim runs as the table owner.
- **S-124:** a scan is archived when it has an archive key. The key is stored only after the archive has accepted the message.
- Migrations 0001 to 0016 are frozen.

## Design

### Migration 0017

| | Up | Down |
|---|---|---|
| TimescaleDB's 90-day policy on `reading_samples` | Removed | Restored with its settings; its first run is a day later |
| `ix_alarm_events_scan_record_id` on `alarm_events (scan_record_id)` | Made | Dropped |
| `ix_scan_records_not_archived` on `scan_records (unix_time_s)`, only rows without an archive key | Made | Dropped |

Where `reading_samples` is not a TimescaleDB table, only the indexes change. Printed as an SQL script it also does only that and says so, because a script cannot ask for TimescaleDB; 0016 does the same. **After going back, the old policy drops old readings again without looking at the archive.**

### The trim, `backend/tankapi/trim.py`

`TANKAPI_TRIM_DATABASE_URL=... python -m tankapi.trim`, as the table owner. The time is the database's own clock.

| What | Deleted when | Never deleted |
|---|---|---|
| Readings with a known time | Older than 90 days (setting `TANKAPI_TRIM_READINGS_DAYS`) **and** older than the oldest scan with a known time and no archive key. On TimescaleDB only whole slices | Anything from that scan's time on |
| Scans with a known time | Older than 30 days | A scan without an archive key; one that an alarm event refers to; each device's newest scan, and its newest scan with a known time |
| Scans without a known time, with their readings | 90 days after the end of the arrival day, which is read from the archive key | The same, and a scan whose key has another form than `raw_archive.py` gives it |
| Minutes, gaps, alarm events and everything else | Never | |

- If an unarchived scan holds the readings back, an error is logged with its device and time.
- "Newest scan with a known time" is the newest one that is not in the future, so one scan with a wrong clock does not push out the real one. All scans of that second are kept.
- **A message stored meanwhile:** an old scan without an archive key could arrive between the look for such a scan and the dropping, and its readings would go. So new scans wait until the readings step has ended. It gives up after 10 seconds without the lock; the next run tries again.
- **A run that stops half way** leaves no half-deleted scan: the readings are one transaction, then each device is one. The next run does the rest.

### No minute is lost

If the minutes are refreshed over a time whose readings were dropped, those minutes are deleted (S-181). And a reading dropped before its minute was made leaves no minute. On TimescaleDB therefore:

1. The trim refuses to run, before deleting anything, when the limit is shorter than the refresh period, when the refresh has no period, or when it has never succeeded.
2. The 90 days are counted back from the last successful refresh instead of from now. If the refresh has stopped, nothing more is dropped. An error is logged when that is more than an hour ago.
3. A slice must also be an hour older than the refresh period, because "90 days" can be an hour more or less where the clock is changed in summer.

Points 2 and 3 are not in S-181. They only make the trim keep more, normally about an hour, and change nothing that was decided.

A reading that arrives when it is already about 90 days old is left out of the minutes, as before.

### `store.py`

Readings with a known time are inserted with `ON CONFLICT DO NOTHING`.

What a message does when it is delivered again **after its scan row was deleted**. This is rare: the queue keeps a message for 14 days at most.

| | Scan with a known time, older than 30 days | Scan without a known time, more than 90 days after arrival |
|---|---|---|
| Scan row | Added again, with a new archive key; the next trim deletes it | Added again; deleted 90 days later |
| Readings | None added while the old ones are there. After 90 days they are added, and dropped again by the next trim | Added again |
| Minutes | Unchanged | None |
| Daily count | Not counted: it counts scans taken today | Not counted |
| Alarm events | None: it is older than one already judged | A second `cannot_evaluate` is possible, if the alarm was judged since |
| `/latest` | Unchanged | The device shows `time-unknown` until its next scan |

If such a message is stored without an archive, its scan has no key and holds the readings back until someone looks. That is on the safe side.

## Files to create or change

| File | Change |
|---|---|
| `backend/migrations/versions/0017_safe_trim.py` (new) | As above |
| `backend/tankapi/trim.py` (new) | As above |
| `backend/tankapi/raw_archive.py` | The folder of a device's day as a function of its own, so the trim reads what the archive writes |
| `backend/tankapi/store.py`, `db.py` | `ON CONFLICT DO NOTHING`; the two indexes |
| `backend/env.example` | The two settings |
| `backend/tests/test_trim.py`, `test_trim_timescale.py`, `test_safe_trim_migration.py` (new) | The rules, the slices and minutes, the migration |
| `backend/tests/test_reading_samples.py`, `test_compress.py`, `test_backend_role.py`, `conftest.py` | A run of the refresh policy; three policies instead of four; the role's rights |
| `backend/README.md`, `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | Status refresh; the row of S-185 becomes Done (PR #400) |
| This spec | New, later with the results |

`backend/bench/tiger_measure.py` does not use the policy and is not changed.

## Interfaces touched

None. No endpoint and no OpenAPI change.

## Acceptance criteria

1. Each limit is tested with rows just inside and just outside, on SQLite and PostgreSQL.
2. Nothing without an archive key is deleted, and an error is logged when that holds the readings back.
3. On TimescaleDB only whole slices go, compressed ones too. Every minute is the same after the trim and after the refresh policy has run.
4. The trim refuses a limit shorter than the refresh period, and nothing is deleted.
5. A second run deletes nothing. After a run that stopped half way, the next one does the rest.
6. A message with an old, unarchived scan, stored while the trim runs, loses no reading.
7. A duplicate that arrives after its scan was deleted adds no reading and no alarm event, and does not fail, also in a compressed slice and as `tankapi_backend`.
8. A device silent for more than 90 days answers `stale` on `/latest`.
9. `tankapi_backend` has no DELETE, UPDATE or TRUNCATE on these tables, and cannot run the trim.
10. The migration runs up, down and up again with rows present, on SQLite, PostgreSQL and TimescaleDB. Migrations 0001 to 0016 are unchanged.
11. The backend component passes with at least 80 % coverage, without and with `TANKAPI_TEST_DATABASE_URL`.

## Test plan

- **Runs:** `PYTHON=python bash scripts/ci/run-component.sh backend`, without and with `TANKAPI_TEST_DATABASE_URL`, then CI. Both on the final code.
- **Test data:** made up in the tests. The trim runs only against the throwaway test database. No bench test; nothing on the board changes.

## Results

30 Dec 2026, on the development PC with PostgreSQL 18.6 and TimescaleDB 2.30.0, on the final code:

| Run | Result | Line coverage |
|---|---|---|
| Without `TANKAPI_TEST_DATABASE_URL` | 782 passed, 323 skipped | 96.3 % |
| With it | 1103 passed, 2 skipped | 97.3 %, `trim.py` 100 % |

- **Each rule was broken on purpose**, 15 changes one at a time in a copy: the archive key, both newest scans, the alarm events, the hold-back, the lock, the refusal and the others. A test failed each time.
- **Speed:** 228,000 scans of three devices were deleted in 10 s; the second run took 1.5 s. The dropping of large slices was not timed.
- **A fault in the test setup, not in the trim:** it pauses TimescaleDB's policies, and if one is in its first run at that moment, TimescaleDB takes that for a crash and does not start it again for minutes. The tests of the trim replace the refresh job by an equal one instead. `more than one bgw job stat found`, seen once in CI on pull request 396, did not come up.
- **CI's first run failed in three tests with plain tables**, because its server has TimescaleDB installed in every new database and a test helper took that for TimescaleDB tables. The trim itself told them apart. The helper now looks for the minutes; CI's setup was repeated locally, where the three failed before and pass after.
- The change is about 360 added lines of code, 253 of them `trim.py` with its explanations, so it is over the 300 that S-181 aimed for; and about 820 lines of tests.
- Not tried: 90 full days of data, and TimescaleDB 2.32 on Tiger Cloud.

## Out of scope

- Running the trim on a schedule: it needs a deployment
- Asking the archive whether an object is still there: the trim trusts the archive key
- Loading old readings back from the archive
- Measuring again, and any Tiger Cloud run (S-187)
- A scan time after the year 9999, which has a story of its own

## Open questions [Confirm]

None.

## PR checklist notes

Branch `feature/S-186-safe-trim`, title `feat(dashboard): delete old readings only once archived (S-186)`, `Closes #392`. No `safety` label. No merge and no auto-merge by the agent.
