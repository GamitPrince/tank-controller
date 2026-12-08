# S-135: Per-minute readings endpoint always returns empty

- Story ID: S-135 (issue #284). Type: bug, severity medium.
- Epic: E4, Phase 1 analytics. Points: 1. Priority: Should. Component: backend (`backend/`). Review flag: one collaborator other than the author. Not a safety path; `.github/` and `interfaces/` are not touched; no migration; no new dependency. Fixes S-118 (PR #242). The `reading_minutes` grant was added to this story by the tech lead on 8 Dec 2026.

## Goal
Make `GET /v1/tanks/{tank_id}/readings/minutes` return the rows that are in `reading_minutes`, and stop it hiding query errors behind an empty answer.

## Phase check
Phase 1. A fix to one read-only cloud endpoint. Nothing is sent to a device; nothing touches trips, interlocks, safe states or the hardwired safety chain (AGENTS.md section 1). Local only: no AWS resource, Docker or paid service.

## Component(s)
Backend (`backend/`), package `backend/tankapi/`.

## Review flags
One collaborator other than the author. No EE review, no `safety` label, no interfaces review.

## The defect
`backend/tankapi/reading_minutes.py` writes the query with `?` placeholders inside SQLAlchemy `text()` and passes the values as a list. `text()` takes `:name` binds with a dict; given a list, SQLAlchemy raises `ArgumentError: List argument must consist only of dictionaries` (reproduced locally on 8 Dec 2026). A bare `except Exception` turns that into `minutes: []`, `more: false`, so the endpoint is empty on SQLite and PostgreSQL alike. The S-118 tests never insert `reading_minutes` rows, so they pass.

Second gap: `backend/sql/backend-role-grants.sql` (S-104) gives the role `tankapi_backend` no access to `reading_minutes` ("which no endpoint reads yet"), and `backend/tests/test_backend_role.py` asserts that. Once the query works, a deployed backend connecting as the role would be refused.

## Decisions already made
- S-118's contract is unchanged: route, parameters, `[start_time, end_time)`, newest first, `limit` default 1440, `more`, 31-day maximum, 422 and 404 rules, `tank_visible` scoping, read-only.
- S-100: `reading_minutes` is a continuous aggregate on PostgreSQL with TimescaleDB only; SQLite has no such table, and there the endpoint keeps answering an empty list.
- AGENTS.md section 7: failures are not silently replaced; a missing table on SQLite is the only case answered as empty.

## Files to create or change
- `backend/tankapi/reading_minutes.py`: named binds (an `expanding` bind for the device IDs) or a SQLAlchemy Core query; answer empty only when `reading_minutes` does not exist (checked with SQLAlchemy's `inspect(...).has_table`), and catch nothing else.
- `backend/tests/test_reading_minutes.py`: data-backed cases below.
- `backend/sql/backend-role-grants.sql`: `GRANT SELECT ON reading_minutes TO tankapi_backend`.
- `backend/tests/test_backend_role.py`: `reading_minutes` decided as read-only; the role runs the endpoint.
- `CHANGELOG.md`, `docs/stories/README.md`.

## Interfaces touched
None. The HTTP response shape is unchanged.

## Acceptance criteria
- With rows in `reading_minutes` for a tank's device, the endpoint returns them with every field filled from the row.
- Rows are newest first (`minute` descending, then `signal_id` ascending).
- A row at `start_time` is included; one at `end_time` is excluded.
- `limit` keeps the newest rows and sets `more` true when older rows in the range were left out; within the limit `more` is false.
- Only rows of devices assigned to the tank during the range are returned; another tank's device rows are not.
- When `reading_minutes` does not exist (SQLite), the answer is an empty list with `more` false.
- Any other database error is not swallowed (the request fails with a server error rather than an empty list).
- The role `tankapi_backend` holds SELECT, and only SELECT, on `reading_minutes`; the endpoint answers 200 when the backend runs as the role (PostgreSQL, S-098 opt-in).

## Test plan
pytest on SQLite through `backend/ci.sh`, 80% gate. SQLite cases create a plain `reading_minutes` table in the test database and insert rows, then check order, boundary, `limit`/`more`, device scoping, the missing-table case and that another error surfaces. A `postgres`-marked test (S-098 opt-in, `TANKAPI_TEST_DATABASE_URL`) inserts `reading_samples`, refreshes the continuous aggregate and reads it through the endpoint. CI runs SQLite only.

## Out of scope
Any change to the response shape or parameters; filtering by signal; cursor paging; the dashboard UI; a Postgres service in GitHub CI.

## Open questions
None.

## PR checklist notes
Branch `bugfix/S-135-reading-minutes-query`. Title `fix(dashboard): per-minute readings query returns stored rows (S-135)`. `Closes #284`. No safety path, no `interfaces/` change, no migration, no new dependency.
