# S-187: Measure the database again and amend ADR-0007

- **Story ID:** S-187 (issue #393, label `story`). Points: 1.
- **Status:** design approved by the tech lead with S-181 on 30 Dec 2026; this is the last of its 6 steps. Measured on this PC; Tiger Cloud not used, see Open questions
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
| `backend/bench/tiger_measure.py`, `backend/tests/test_bench.py`, `backend/bench/README.md` | `fill --pack` compresses after each day, so that 90 days fit on the disk, and rebuilds the indexes at the end. `fill` finds the loaded hour by its time, not by searching all readings |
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

## Results

30 Dec 2026, PostgreSQL 18.6 and TimescaleDB 2.30.0 on the development PC (4 processor threads). One simulator device, 23 signals a second, noise of up to 20 stored units. Measured unless marked otherwise.

### In short

1. **S-181's prediction holds.** The database for 100 devices after one year comes to 431 to 744 US dollars a month (calculated); predicted were 434 to 757, and S-179's old tables were 1,668 to 6,926.
2. **Storing and reading stay fast with 90 days of data.** Storing one message: 59 ms, where S-179 had 3,282 ms.
3. **One new problem: the daily limit check.** For every message it counts all of today's scans of the whole plant. With 20 devices in one plant, storing one message takes about 0.7 s late in the day. It needs a story of its own before a large plant is connected.

### Size

| One device-day | S-179, old tables | S-181 predicted | Now, uncompressed | **Now, stored** |
|---|---|---|---|---|
| Readings | 595 MB in two tables | 5.4 MB | 525 MB | **5.4 MB** (2.7 bytes a reading) |
| `untimed_readings` | none | none | 0 | 0 |
| `scan_records` | 30 MB (33 with S-180's index) | 33 MB | 33 MB | **33 MB** (378 bytes a scan) |
| `reading_minutes` | 5.7 MB | 0.3 MB | 5.7 MB | **0.22 MB** |
| **Total** | **630 MB** | 39 MB | 564 MB | **38 MB** |

- "Stored" is the average of 95 days: 188.9 million readings. A single day compressed alone needs 6.3 MB (3.2 bytes a reading), because PostgreSQL grows files in steps.
- **Still uncompressed on average** (calculated): 4.1 hours of readings, 90 MB per device, and 12 days of minutes, 69 MB. S-181 said 0.09 GB for the readings.
- **`scan_records` is now the largest daily part:** 85 percent. More than half of its 378 bytes are archive key (92 characters) and the index on device, boot ID and sequence (104 bytes).
- S-179's smaller table without boot ID, sequence and position needs 1.2 bytes a reading here for one day, 0.92 in S-179. Why it differs was not examined.
- Late data does not swell the table: an hour that arrived in a compressed slice took 22 MB at first and 1 MB after the policy and a vacuum. **But `compress_chunk` called by hand on such a slice leaves its empty indexes behind**, 61 MB in the measuring database until they were rebuilt. The policy rebuilds them itself.

### Speed, one device

Typical time in milliseconds, slowest 5 percent in brackets; 50 runs each.

| Question | S-179, 1 day | S-179, 90 days | S-179, 90 days with index | Now, one hour stored | **Now, 95 days** |
|---|---|---|---|---|---|
| Storing one message | 89 | 3,282 | 87 | 42 | **59** |
| `/latest` | 93 | 2,038 | 41 | 33 (75) | **34** (75) |
| Readings, 1 hour | 241 | 597 | 424 | 70 (117) | **71** (117) |
| Minutes, 1 day | 22 | 35 | 47 | 2 | **35** (126) |
| Minutes, 31 days | | | | 2 | **169** (190) |
| Alarms, 1 day | 3 | 3 | 3 | 2 | **2** (3) |
| Daily limit check | 13 | 842 | 7 | 2 | **9** (10), 15 on a full day |

- S-179's 90 days had the scans alone; these have all readings, in 381 slices. S-179's test suite ran during some of its runs, so its figures are too high; compare the order of size only.
- Storing: 721 messages each. The 95-day run was at 14:08 UTC with about 45,000 scans of that day already stored, and the limit check explains most of the difference to 42 ms.
- The first hour has almost no minutes to read, so "2" says little.
- A late message into a compressed slice: 54 ms.

### Insert rate

| | S-179 | Now |
|---|---|---|
| One process | 11 messages a second | **24** |
| One process, 4 connections | 11 | 36 |
| Two processes | | 34 |
| Four processes | 36 | **56** |
| Database calls per message | 39 | **30**; 13 for one already stored |

100 devices need 20 messages a second, 1,000 need 200. On an almost empty day one process would just manage 100 devices. This PC runs the database and the backend on the same four threads, so a server will differ.

### The daily limit check in a large plant

For every message, `limits.py` counts today's scans of the tank and then of the whole plant. The count starts at zero at 00:00 UTC and grows all day. Measured with a full day of scans for each device; 20 runs of the check and 20 messages each.

| Devices in one plant | Plant check | Storing one message | Work a second at 1 message per device every 5 s (calculated) |
|---|---|---|---|
| 1 | 17 ms | 85 ms | 0.02 s |
| 5 | 129 ms | 230 ms | 0.2 s |
| 10 | 440 ms | 233 ms | 0.5 s |
| 20 | 497 ms | 707 ms | **2.8 s** |

- The work grows with the square of the number of devices in a plant. 20 devices already keep about three processes busy at the end of the day; a plant with 100 would need far more than one server.
- The times vary a lot between runs (10 devices: check 440 ms alone, but 233 ms for a whole message), so take them as an order of size.
- **This was there before S-181 and is not caused by it.** S-180's index made one device fast and left the counting. The same check costs one device little: 15 ms.
- Not fixed here. A counter per tank and day, or a check once a minute instead of for each message, would remove it.

### The trim

On 95 days of one device, 8.2 million scans and 188.9 million readings:

| | |
|---|---|
| First run | 4 min 15 s: 19 slices dropped, 5.6 million scans deleted, about 22,000 a second |
| Dropping 21 slices alone | 0.06 s. New messages wait only for this part |
| Second run | 3 s, 286 scans |
| Minutes before and after, and after a refresh | 3,147,826, with the same checksum |

- Run daily, a device has 86,400 scans to delete, about 4 s: 7 minutes a day for 100 devices, over an hour for 1,000 (calculated).
- The space of deleted scans is used again, but not given back: the table stayed at 3.1 GB. So the trim has to run from the first month on.
- A refresh started by hand with `CALL run_job` does not count as the last success, so the trim then keeps more and logs an error. That is the safe side.

### Migrations 0014 to 0017

Seconds. The tables held one device-day, then three:

| | 1 day (2.0 million readings) up | down | 3 days (6.0 million) up | down |
|---|---|---|---|---|
| 0014 complete samples | **222** | 79 | **446** | 366 |
| 0015 store once | 24 | 48 | 133 | 131 |
| 0016 compress | 2 | 13 | 2 | 46 |
| 0017 safe trim | 2 | 3 | 2 | 3 |

- Each needs 1 to 2 s only to start. "Down" is the time to undo that migration.
- 0014 and 0015 leave the space of the old rows behind: 1.27 GB for one day and 3.9 GB for three, until the slices are compressed or the table is vacuumed.
- **With 90 days of one device they would take hours (calculated).** That does not matter: they run on an empty database before anything is deployed (S-181).

## Compared with the predictions of S-181

| S-181 said | Measured | |
|---|---|---|
| 2.7 bytes a reading, compressed | 2.7 over 95 days, 3.2 for a single day | Holds |
| 269 to 270 uncompressed | 264 | Holds |
| 33 MB of scans a day | 33 | Holds |
| 0.3 MB of minutes a day | 0.22 | Better |
| 0.09 GB uncompressed per device | 0.09 (calculated) | Holds |
| One hour of one signal, 2 ms of database time; `/latest` 13 ms | `/latest` 5 ms of database time; the first not measured apart | Better |
| Late readings in a compressed slice, 5 to 9 ms a message | 54 ms for the whole message, against 42 | Holds |
| 434 to 757 US dollars | 431 to 744 | Holds |

Missed: nothing on size and cost. Not foreseen: the limit check above.

## Cost (calculated)

S-179's method, prices and assumptions, which also give S-181's 434 to 757 when its sizes are put in.

| Kind | What |
|---|---|
| Measured | 5.39 MB of readings, 32.7 MB of scans and 0.216 MB of minutes per device and day |
| Calculated | 90 MB of readings and 69 MB of minutes per device not compressed yet |
| Assumed | real data compresses five times worse than the simulator's; readings kept 90 days, scans 30, minutes forever; computing power 36, 353 and 1,413 US dollars a month (North Virginia); storage 0.212 or 1.06 US dollars per GiB and month |
| Not included | copies for high availability, taxes, everything on AWS |

US dollars a month on Scale at the end of the year, storage price low to high:

| Devices | Stored | **Now** | S-179, tables then | S-179, new design as estimated |
|---|---|---|---|---|
| 5, year 1 | 18 GiB | **40 to 56** | 102 to 365 | 41 to 62 |
| 5, year 5 | 26 GiB | **41 to 63** | 153 to 622 | 44 to 77 |
| 100, year 1 | 369 GiB | **431 to 744** | 1,668 to 6,926 | 456 to 866 |
| 100, year 5 | 516 GiB | **462 to 900** | 2,697 to 12,071 | 519 to 1,182 |
| 1,000, year 1 | 3,687 GiB | **2,195 to 5,321** | 14,559 to 67,141 | 2,440 to 6,546 |
| 1,000, year 5 | 5,156 GiB | **2,506 to 6,878** | 24,850 to 118,596 | 3,071 to 9,705 |

- **At 100 devices most of the bill is now computing power** (353), unless the high storage price applies. That figure is assumed, and the limit check would raise it. So the quote for Mumbai matters more than any further saving of space.
- If real data compressed as well as the simulator's, 100 devices would cost 387 to 521 after a year. Only a real plant can show that.
- ADR-0007's estimate for the whole cloud at 100 devices was 370 to 860. The database alone still takes most of that.

## S-181's acceptance criteria, one by one

All tests named passed on 30 Dec 2026 on SQLite and TimescaleDB, as far as each applies.

| | Criterion | Met | Proof |
|---|---|---|---|
| 3 | Each reading in exactly one table; sent equals stored | Yes | `test_store.py::test_each_reading_is_in_exactly_one_table`; here 3,600 scans of 23 signals stored in each load |
| 4 | Same answers and alarm events as before | Yes | `test_one_table.py`, its answers fixed before the change; `test_compress.py::test_every_answer_is_the_same_after_compression` |
| 5 | Late scan found, minute corrected; duplicate adds nothing, also after its scan was deleted | Yes | `test_compress.py::test_a_late_scan_is_found_and_corrects_its_compressed_minute`; `test_trim.py::test_a_duplicate_of_a_deleted_scan_changes_nothing_that_is_shown`; `test_trim_timescale.py::test_the_backend_stores_a_duplicate_in_a_compressed_slice` |
| 6 | The trim removes nothing that is not archived, and never a minute | Yes | `test_trim.py`, `test_trim_timescale.py`; here all 3.1 million minutes unchanged |
| 7 | Silent for more than 90 days is `stale`, not 404 | Yes | `test_trim.py::test_a_device_silent_for_more_than_90_days_is_stale` |
| 8 | The backend's role has no DELETE, UPDATE or TRUNCATE | Yes | `test_backend_role.py::test_the_role_holds_exactly_the_decided_rights` |
| 9 | 0001 to 0013 unchanged; all run up, down and up with rows | Yes | No difference in Git since S-180; `test_complete_samples.py`, `test_store_once.py`, `test_compress.py`, `test_safe_trim_migration.py`, `test_db_migrations.py`; here 0014 to 0017 down and up with 6 million readings, and all 17 down to nothing and up again with rows on both databases |
| 10 | Tests pass with 80 percent or more; size measured again | Yes | Runs below; Size above |

On 9: the tests take all migrations up, down and up on an empty database, and 0013 to 0017 with rows. So the whole way down and up with 196 scans and 4,508 readings was run by hand on TimescaleDB, and with the scans checked on SQLite. No row was lost down to 0009; below that the tables themselves go.

## Test runs

On the final code:

| Run | Result | Line coverage |
|---|---|---|
| Without `TANKAPI_TEST_DATABASE_URL` | 782 passed, 324 skipped | 96.3 % |
| With it | 1104 passed, 2 skipped | 97.3 % |

## What this does not show

- **Real plant data**, which will compress worse; the cost assumes five times
- Many devices together over 90 days. Sizes are per device, and rows of different devices are never packed together
- Tiger Cloud, its newer TimescaleDB, and the speed in Mumbai
- Untimed scans in the trim's time

## Recommendation for gate 3

The decision is the tech lead's. **On our side the database is ready to be priced:** the tables no longer stand in the way, and Scale stays the target.

1. Get the quote for Scale in Mumbai, with two things in writing: whether a GiB is counted before or after compression, and the price of the computing power for 100 devices.
2. If the high storage price applies, 100 devices still stay below about 750 US dollars a month in the first year.
3. Fix the daily limit check before a plant with more than a few devices is connected.

## Out of scope

- Any fix that a figure calls for: a story of its own
- Tiger Cloud, any account step, the quote, and gate 3 itself
- Real plant data: none exists

## Open questions [Confirm]

1. **Repeat the sizes on Tiger Cloud's free service?** Only if the tech lead agrees. It would show that the four new migrations, the compression and the trim work on Tiger Cloud's newer TimescaleDB (2.32.3 in S-179), and that the bytes per reading are the same there. It would not show the speed or the price in Mumbai. It is limited to 1 GiB, so about one device-day.

## PR checklist notes

Branch `feature/S-187-measure-again`, title `perf(dashboard): measure the database again (S-187)`, `Closes #393`. No `safety` label. No merge and no auto-merge by the agent.
