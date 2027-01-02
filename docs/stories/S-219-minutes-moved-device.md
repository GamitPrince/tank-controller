# S-219: Per-minute readings of a moved device

- Story ID: S-219 (issue #463, bug). Component: backend (`backend/`). Review flag: one collaborator other than the author. No safety path, no migration, no new dependency, `interfaces/` unchanged.

## Goal
`GET /v1/tanks/{tank_id}/readings/minutes` returns only minutes measured on the asked tank. It returned every minute of any device that was on the tank at some time in the period, also minutes from another tank, which may be another customer's. Found in S-217.

## Phase check
Phase 1, read-only. Nothing is stored or sent to a device; no AWS.

## Decisions already made
- ADR-0007 decision 2 and ADR-0008 decision 3: each user only sees their own customer's data.
- S-074 (assignments are `[from, to)`), S-217 (the same rule in the level history).
- A minute is returned only if the device was on this tank for all of it. The minute of a claim, move or release may mix two tanks, and one average cannot be split, so it is left out.
- The rule is the same for service staff: the answer is about one tank.

## Acceptance criteria
- A device moved between two customers' tanks inside the period: each tank gets only its own minutes; the minute of the move is on neither.
- The start and end of the asked period select minutes as before.
- `limit` and `more` count only the minutes the tank may see.
- Overlapping assignments give 500, as in the level history.

## Other endpoints checked
Level history (S-217), device readings, latest values, alarm history and the level of a reading already limit by the time of the assignment. No other has this fault.

## Test plan
pytest, SQLite with the stand-in minute table (`backend/tests/test_reading_minutes.py`); the existing TimescaleDB test stays.

## Files to create or change
`backend/tankapi/ownership.py` (`tank_stretches`, moved from `level_history.py`), `level_history.py`, `reading_minutes.py`, the test, `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md`.

## Out of scope
A `device_id` on each minute, limits of users to plants or tanks (S-221), CSV export (S-220).

## Open questions
None.
