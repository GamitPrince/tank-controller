# S-181: Store each reading once, in one compressed table

- **Story ID:** S-181 (#387). Type: story. Points: 2 for this spec; the work is split into stories of its own (see The split).
- **Status:** **approved by the tech lead on 30 Dec 2026.** No code is written yet; it comes in S-182 to S-187.
- **Component:** backend (`backend/`), title scope `dashboard` (S-066 [Confirm] 1)
- **Phase check:** Phase 1, read-only for plant data. Only how the cloud stores readings changes. Nothing is sent to a device, no new signal, nothing touches trips, interlocks, safe states or the hardwired safety chain.
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/`, `.github/` and Terraform are not changed.
- **Comes after:** S-180, the index on `scan_records` (migration 0013).

## Goal

Store each reading once instead of twice, compressed, so that the database is affordable (S-179), before there is real data to move.

## Decisions already made

- **ADR-0007 decision 5:** raw archive forever, per-minute summaries forever, per-second readings 90 days, dropped only once the raw archive holds the originals.
- **S-040, S-072:** a scan whose time is not known is never given its arrival time, and a gap is never filled.
- **S-100:** `reading_samples` is the hypertable, `reading_minutes` its per-minute summary, made from good samples only.
- **S-104, S-124:** the backend's role never gets DELETE; trimming runs as the table owner.
- **S-179:** measured on Tiger Cloud and locally; one compressed table is recommended before any paid plan. **Gate 3 stays the tech lead's decision. This story needs no account and no paid plan.**
- Existing migrations are frozen. Only new ones are added.

## The design in short

| Table | Today | After |
|---|---|---|
| `reading_samples` | A second copy of every reading with a known time | **The only copy**, complete and compressed |
| `readings` | Every reading | Renamed `untimed_readings`: only readings of scans without a known time |
| `reading_minutes` | Not compressed | Compressed, content unchanged |
| `scan_records` | Kept forever | Kept 30 days, with exceptions |

### Why change `reading_samples` and not make a new table

The minutes hang on `reading_samples`. A new table would need new minutes, and those could not be calculated again for anything older than 90 days. Changing the table in place keeps them; tested, see Measurements.

### Columns of `reading_samples`

- **Stay:** `device_id`, `signal_id`, `t`, `position`, `quality`, `value_int`, `value_bool`
- **New:** `age_ms`, `boot_id`, `sequence`, `signal_list_version`. With them a reading is complete, and no reader has to look into `scan_records`.
- **Goes:** `scan_record_id`, with its foreign key. The key would make every deletion of a scan search all readings.
- **Primary key:** `(device_id, signal_id, t, sequence, boot_id, position)`. It also serves the reads, so the separate index goes. `position` stays in it because the decoder accepts the same signal twice in one scan.
- **Checks:** the value rule of `readings` (a fault carries no value) and the "not negative" rules move here too.
- **Compression:** grouped by `device_id, signal_id`, sorted by `t, sequence`.

## How each case is handled

### Scans whose time is not known

They have no place on a time axis, so they cannot go in the compressed table. Their readings stay in the plain table, renamed `untimed_readings` so that nobody mistakes it for all readings. Each reading is still stored exactly once.

Normally these are the few seconds before the clock is set. A device that never gets the time would add about 0.2 GB a day here, uncompressed. It is already shown as `time-unknown`.

### Duplicates

- The check stays where it is: device, boot ID and sequence are unique in `scan_records`, so a scan delivered twice is skipped before any reading is written.
- Behind it stands the new primary key. Readings are inserted with `ON CONFLICT DO NOTHING`, so a duplicate that arrives after its scan row was deleted adds nothing and does not fail the message.

### Late scans

A backlog after an outage lands in parts of the table that are already compressed. TimescaleDB accepts such rows, readers see them at once, the minutes are corrected, and the compression policy packs them later. Tested, also with the restricted backend role.

A scan already older than 90 days when it arrives is stored, left out of the minutes, and removed at the next trim. That is the same as today; the raw archive keeps it.

### Compression timing

Uncompressed rows are 270 bytes against about 3, so the newest, uncompressed part matters most. Decided: time slices (chunks) of 6 hours instead of 1 day, compressed 1 hour after a slice ends. Then about 4 hours are uncompressed on average, not 1.5 days: 0.09 GB per device instead of 0.8 GB.

`reading_minutes` is compressed after 7 days. Its refresh still covers the last 90 days.

### The 90 days

TimescaleDB's own 90-day policy is removed, because it does not look at the raw archive and so breaks ADR-0007 decision 5. `trim.py` takes over:

1. Find the oldest scan with a known time that has no archive key.
2. Drop only slices that are wholly older than 90 days **and** older than that scan. If such a scan holds back the trim, log an error.
3. Delete old scans (next section).

If the trim does not run, the database grows, but nothing is lost.

**A trap to guard against:** if the minutes are refreshed over a time whose readings were dropped, **the minutes are deleted**. Tested: 61 minutes became 0. So the trim refuses a limit shorter than the refresh period, and a test checks it.

### How long `scan_records` is kept

Once the readings are compressed, this is the biggest table: 377 bytes per scan with S-180's index, about 33 MB per device and day.

Decided: **30 days**, only if the scan is in the raw archive. These are kept longer:

- a scan that an alarm event refers to (alarm events are append-only)
- the newest scan and the newest scan with a known time of each device, so that a silent device still shows as `stale` and not as unknown
- a scan without an archive key

A scan without a known time, and its readings, are deleted 90 days after arrival. The arrival day is part of the archive key.

30 days is longer than a repeated delivery can take: the queue keeps a message for 14 days at most, and the device sends again within minutes. After 30 days `uptime_ms` is only in the raw archive; no endpoint uses it.

## Everything that uses the two tables

| Where | Change |
|---|---|
| `db.py` | `SampleRow` gets the new columns; `ReadingRow` becomes the untimed table; `ScanRow` loses `samples`, and `to_record` goes or serves tests only |
| `store.py` | Each reading goes to one table, inserted in bulk |
| `readings.py` | Points come from `reading_samples` alone. `untimed` counts from `untimed_readings`. The ownership rules (S-078) apply to `t` |
| `latest.py` | Newest values from `reading_samples` alone. The state of the device still comes from `scan_records` |
| `alarm_events.py` | It reads `scan.readings` today. It gets the decoded record of each new scan instead. **Judging does not change** |
| `alarm_rules.py`, `level.py`, `tank_level.py`, `liveness.py` | None: they work on a decoded `Reading`, not on a table |
| `reading_minutes.py` | None: the summary keeps its name and columns |
| `limits.py` | None: it counts today's scans |
| `trim.py` | Rewritten as above |
| `sql/backend-role-grants.sql`, `test_backend_role.py` | The new table name. Still only SELECT and INSERT |
| `bench/tiger_measure.py` | It names both tables, so it changes with each step that would break it |

No answer of an endpoint changes, so `interfaces/` and the dashboard are not touched. One difference: two scans of one device in the same second are ordered by sequence and not by row number.

## SQLite in the tests

- The migrations give SQLite the same tables without compression, slices or policies, as in S-100. There the trim deletes rows; on TimescaleDB it drops slices. Both ways are tested.
- SQLite returns times without a time zone, and until now no code read `t` back. One helper turns `t` into Unix seconds for both databases, with a test on a PC clock that is not UTC.
- Compression, late rows and dropped slices can only be tested on TimescaleDB. CI has it since S-112.

## Measurements

Local PostgreSQL 18.6 with TimescaleDB 2.30.0, 29 Dec 2026, throwaway databases, now deleted. Simulator data with noise, one device-day (1,987,200 readings).

| Question | Result |
|---|---|
| Bytes per reading, compressed | **2.7**; S-179's 0.98 was for a table without boot ID, sequence and position |
| Bytes per reading, not compressed | 269, half of it the key |
| Keeping `scan_record_id` instead of boot ID and sequence | 2.6 with one device, 3.9 with the row numbers of many devices mixed |
| One hour of one signal, database time | 2 ms; 82 ms with a join to `scan_records`; 396 ms from today's tables |
| `/latest`, database time | 13 ms |
| Storing the readings of a late message in a compressed slice | 5 to 9 ms per message |
| Duplicate in a compressed slice, as the backend role | Ignored, no error |
| Changing the table in place, minutes attached | Works; all minutes kept |
| Compressing the minutes after 7 days with a 90-day refresh | Accepted; a late reading still corrected a compressed minute |
| Refreshing over dropped readings | **Deletes the minutes** |
| Deleting scans, alarm events with an index on the scan | 14,000 in 0.4 s. Without it, 1,000 took as long |

Not tested: TimescaleDB 2.32 on Tiger Cloud, real plant data, 90 full days.

### Cost, calculated

100 devices after one year on Scale, in US dollars a month, with the prices and assumptions of S-179: real data compresses five times worse than the simulator's, 353 of the total is computing power, and the range is the unclear storage price.

| | Stored | A month |
|---|---|---|
| Today's tables (S-179) | | 1,668 to 6,926 |
| This design, scans kept 90 days | 564 GiB | 472 to 950 |
| **This design, scans kept 30 days** | 382 GiB | **434 to 757** |

S-179 estimated 456 to 866 for its simpler version of this design.

## The split

One issue and one pull request each, in this order, about 300 changed lines at most. Every step leaves a working backend. Each gets a short spec of its own before its code. Until step 3, readings are still stored twice.

| Story | Content | Migration | Points |
|---|---|---|---|
| 1. S-182 (#388), complete samples | New columns and primary key, existing rows filled in, `scan_record_id` removed, store writes the full row | 0014 | 3 |
| 2. S-183 (#389), read from one table | `readings.py`, `latest.py`, the time helper, alarms judged from the decoded record | none | 3 |
| 3. S-184 (#390), store once | Rows with a known time checked against `reading_samples`, then removed from `readings`; rename to `untimed_readings`; grants; the old trim removed | 0015 | 3 |
| 4. S-185 (#391), compress | Compression of both tables, 6-hour slices, tests with late and duplicate rows | 0016 | 2 |
| 5. S-186 (#392), keep and delete | 90-day policy removed, the new trim, 30 days of scans, `ON CONFLICT DO NOTHING`, an index on the scan in `alarm_events` and one on scans without an archive key | 0017 | 3 |
| 6. S-187 (#393), measure again | S-179's measurements repeated locally, and on Tiger Cloud's free service if the tech lead agrees; ADR-0007 amended with the result | none | 1 |

Between steps 3 and 5 TimescaleDB's own 90-day policy still works, without looking at the archive. **So nothing with real data may be deployed before step 5.**

Migrations 0014 and 0015 move existing rows and are tested with rows in the tables, up and down. 0015 stops without a change if a reading with a known time is missing from `reading_samples`. Going back restores the old tables from what is stored; dropped data does not return.

## Files to create or change

This story: this spec, its row in `docs/stories/README.md`, `PROJECT-STATUS.md`, `CHANGELOG.md` and `AGENTS.md`.

The later stories: the files in "Everything that uses the two tables", `backend/migrations/versions/0014` to `0017`, the tests beside them, `backend/README.md`, and the status files each time.

## Interfaces touched

None. No endpoint, no OpenAPI change, no change to the records.

## Acceptance criteria

For this story:

1. The tech lead has answered every question, and the answers are in this spec.
2. One issue exists for each step.

For the steps together:

3. Every stored reading is in exactly one table. The number of readings sent and stored is the same, for scans with and without a known time.
4. The answers of `/readings`, `/latest` and the minutes, and the alarm events, are the same before and after for the same messages.
5. A late scan in a compressed slice is found by `/readings` and corrects its minute. A duplicate adds nothing, also after its scan row was deleted.
6. The trim removes no reading and no scan that is not in the raw archive, and never a minute.
7. A device silent for more than 90 days answers `stale` on `/latest`, not 404.
8. The backend's role still has no DELETE, UPDATE or TRUNCATE on these tables.
9. Migrations 0001 to 0013 are unchanged; all migrations run up, down and up on SQLite and TimescaleDB with rows present.
10. Tests pass with 80 percent or more. The size per device-day is measured again and recorded.

## Test plan

This story: none, it is a document. The steps: `PYTHON=python bash scripts/ci/run-component.sh backend`, without and with `TANKAPI_TEST_DATABASE_URL`, then CI. All data comes from the simulator. No bench test: nothing on the board changes.

## Out of scope

- Any paid plan or account step, gate 3 itself, and the quote
- Running the trim on a schedule: it needs a deployment
- Reloading old readings from the raw archive
- Making `scan_records` a compressed hypertable: 20 bytes per scan instead of 377, but its duplicate check would then have to include the time. Worth a look at 1,000 devices
- A shorter archive key (92 characters in every scan)
- Moving old data to cheap storage

## Answers of the tech lead (30 Dec 2026)

The tech lead took every recommendation:

1. **Readings of scans without a known time** stay in the present plain table, renamed `untimed_readings`. Dropping them would lose the count that our service staff see.
2. **Boot ID and sequence are copied into each reading.** It costs almost nothing once compressed, and reading needs no second table.
3. **6-hour slices, compressed 1 hour after they end.** One-day slices would need about 0.2 GB more per device.
4. **Scans are kept 30 days**, with the exceptions above. 90 days would cost 38 to 193 US dollars more a month at 100 devices.
5. **Untimed scans are deleted 90 days after arrival, once archived.** This replaces S-124, which kept them forever.
6. **Our own trim replaces TimescaleDB's 90-day policy.** Only so is nothing dropped that the raw archive does not hold.
7. **The minutes are compressed after 7 days.** They are kept forever, and shrink from 5.7 to about 0.3 MB per device and day.
8. **All six steps come before anything is deployed.** With no real data, a mistake costs nothing.

**Per-second readings stay 90 days**, as in ADR-0007 decision 5; after that the per-minute summary serves analysis. One month was considered. The number of days is a setting of the trim, so it can be shortened later; the refresh period of the minutes must then be shortened first (see the trap above), and ADR-0007 amended.

## PR checklist notes

Branch `feature/S-181-store-readings-once`, title `docs(docs): specify storing each reading once (S-181)`, `Closes #387`. No safety path, no `interfaces/` change.
