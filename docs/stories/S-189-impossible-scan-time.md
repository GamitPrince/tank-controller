# S-189: One impossible scan time loses the whole message

- **Story ID:** S-189 (issue #403, label `bug`). Points: 1.
- **Status:** ordered by the tech lead on 31 Dec 2026, before the AWS data path
- **Component:** backend (`backend/`), title scope `dashboard` (S-066 [Confirm] 1)
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed.

## Goal

A scan whose time cannot be stored costs neither its own readings nor the other scans of its message.

A message carries up to five scans. The schema allows any whole number as a scan's time `t`. A time past the year 9999 made the backend fail while it stored the message. The whole message was rolled back, delivered again, and failed again each time, so up to four good scans were lost with the bad one. On Windows, which is only our development PC, this already began at the year 3001.

Our firmware takes its time from SNTP and has not been seen to send such a time. A damaged record or a faulty device could.

## Phase check

Phase 1, read-only for plant data. Only what the backend stores changes. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **ADR-0004, decision 11:** a scan can say that its time is not yet known. Such a scan is stored, counted, and never placed on a time axis (S-184).
- **AGENTS.md section 7:** a faulty value is flagged, never silently replaced.
- **S-083:** a time too far ahead of the server clock is not believed and shows as `time-unknown`.

## Design

`ingest.py` looks at each scan after decoding. **A time after the end of the year 9998 is marked as not known**, and a warning names the device and the scan. Everything else about the scan is kept, so its readings go to `untimed_readings`, and an alarm limit of its tank reports that it cannot be judged. The two times in a gap record are treated the same way.

- **Not guessed:** no other time is put in its place. The raw archive keeps the message as the device sent it.
- **Why not the year 9999:** PostgreSQL returns a time in the zone of the session, and in a zone ahead of UTC the last hours of 9999 fall into the year 10000, which Python cannot hold.
- **A time that is wrong but can be stored,** such as the year 5000, is stored as before and shows as `time-unknown` (S-083).
- `db.py` no longer uses `datetime.fromtimestamp`, which on Windows stops at the year 3000.

Refusing the message would lose the good scans too, because the device already has its confirmation. Leaving out only the bad scan would lose its readings and leave a hole without a gap record.

## Files to create or change

| File | Change |
|---|---|
| `backend/tankapi/ingest.py` | An impossible time is marked as not known, with a warning |
| `backend/tankapi/sample_time.py` | The last time that can be stored |
| `backend/tankapi/db.py` | The time of a reading worked out the same way on every computer |
| `backend/tests/test_ingest.py` | The tests below |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story; the row of S-187 becomes Done (PR #402) |
| This spec | New |

## Interfaces touched

None. No endpoint, no migration, and the record schema stays as it is.

## Acceptance criteria

1. A message with one scan of an impossible time is accepted, and all five scans are stored.
2. The bad scan is stored with its readings and an unknown time; the good scans keep theirs.
3. The same message delivered again adds nothing.
4. A gap record with an impossible time is stored, with that time as not known.
5. The last time allowed can be stored and read back in every time zone.
6. A warning names the device and the scan.
7. The new tests fail with the old code, and the backend component passes with at least 80 % coverage.

## Test plan

- **Automatic,** on SQLite and PostgreSQL: times just past the limit, past the year 9999, past what the database column holds, and a number of 6,000 digits.
- **Bench or simulator:** not needed.

## Results

31 Dec 2026, on the development PC, on the final code:

| Run | Result | Line coverage |
|---|---|---|
| Without PostgreSQL | 790 passed, 332 skipped | 96 % |
| The PostgreSQL tests | 330 passed | 97 % together with the run above |

With the old code all 8 new cases fail on SQLite: the five impossible times, both gap cases, and on Windows also the last time allowed.

## Out of scope

- Any other number too large for the database, such as an uptime above 2^63. Such a message still fails at every delivery and ends in the dead-letter queue
- One failing message also delays the others that were fetched with it, because `consumer.py` stops the whole batch. To solve with the AWS data path
- A date that is wrong but possible

## Open questions [Confirm]

None.

## PR checklist notes

Branch `bugfix/S-189-impossible-scan-time`, title `fix(dashboard): keep a message with an impossible scan time (S-189)`, `Closes #403`. No `safety` label. No merge and no auto-merge by the agent.
