# S-118: Per-minute aggregated readings endpoint

- Story ID: S-118 (issue #241).
- Epic: E4, Phase 1 analytics. Points: 1. Priority: Should. Component: backend (`backend/`). Review flag: one collaborator other than the author. Not a safety path; `.github/` and `interfaces/` are not touched; no migration; no new dependency.
- Serves per-minute aggregated readings from `reading_minutes` continuous aggregate (S-100). Complements the per-second readings endpoint (S-072).

## Goal
Give a tank's own people, and our service staff, a way to query per-minute aggregated statistics (min/max/avg/count per signal) over a time range, to monitor tank health and make maintenance decisions. The aggregate is a pure read-only query from an existing cloud table; nothing writes.

## Phase check
Phase 1. One read-only endpoint over an existing cloud table. The data is advisory cloud analytics about readings (S-034); the aggregates are built from good samples only (S-100). **Nothing is sent to a device** and nothing touches trips, interlocks, safe states or the hardwired safety chain (AGENTS.md section 1). No AWS resource, Docker or paid service; the backend still runs locally only.

## Component(s)
Backend (`backend/`), package `backend/tankapi/`.

## Review flags
One collaborator other than the author (`interfaces/` is not touched, so no interfaces review beyond that; not a safety path, so no EE review and no `safety` label).

## Decisions already made
- **S-100:** the `reading_minutes` continuous aggregate — `device_id`, `signal_id`, `minute` (time_bucket), `samples` (total count), `good_samples` (count where quality = 0), `worst_quality`, `min_value`/`max_value`/`avg_value` (over good samples only), `true_samples` (count where quality = 0 and value_bool is true).
- **S-091, S-078:** a tank's history is scoped by `tank_visible` — service sees every tank; any other caller only their own customer's tanks; an unknown or another customer's tank answers the same 404 so IDs cannot be probed. This endpoint reuses that helper unchanged.
- **ADR-0008 decision 3, S-080:** every service `/v1` request is recorded in `audit_entries` by the middleware; customer callers are not. This route is under `/v1`, so it is covered with no extra code.

## Files to create or change
- `backend/tankapi/reading_minutes.py` (new): `GET /v1/tanks/{tank_id}/readings/minutes` and its router.
- `backend/tankapi/main.py`: include the new router on `v1`, as `alarm_history` is.
- `backend/tests/test_reading_minutes.py` (new).
- `backend/README.md`, `docs/stories/README.md`, `CHANGELOG.md`.

## Interfaces touched
None outside the HTTP surface. No change in `interfaces/`, no migration, nothing to a device.

## Acceptance criteria
- `GET /v1/tanks/{tank_id}/readings/minutes?start_time=<iso>&end_time=<iso>&limit=<n>` returns the per-minute aggregates for the tank's device(s), whose `minute` timestamp is in `[start_time, end_time)` (start included, end excluded), newest first (`minute` descending), at most `limit` rows. `more` is true when older rows in the range were left out by the limit.
- `start_time` and `end_time` are ISO 8601 datetime strings with timezone (e.g. `2026-11-28T10:00:00+00:00`), and `limit` defaults to 1440 (24 hours of one-minute rows). A range that is empty, inverted or wider than the maximum (31 days) answers 422.
- Each returned row carries `minute`, `signal_id`, `samples`, `good_samples`, `worst_quality`, `min_value`, `max_value`, `avg_value`, `true_samples`. Missing aggregates (a signal with no good samples in that minute, or the signal_id never sent a reading) are excluded from the response.
- Scoping is `tank_visible`: service sees every tank; any other caller only their own customer's tanks; an unknown or another customer's tank answers 404 identically.
- Read access matches the readings endpoint (S-072): any of the caller's roles (operator, maintenance, admin) for their own customer's tanks, plus service for all.
- The route is read-only: the router defines only `GET`, so other methods answer 405; nothing in the module writes to the database or sends anything to a device.
- Service requests are recorded in `audit_entries` by S-080's middleware (it wraps all `/v1`); no extra audit code is added here.

## Test plan
pytest on SQLite, and on the local PostgreSQL when `TANKAPI_TEST_DATABASE_URL` is set (S-098); CI runs the `backend` job on SQLite only with the 80% gate. Cases:
- rows returned newest first (minute descending);
- the `[start_time, end_time)` boundary (a row at start_time is included, one at end_time is excluded);
- `limit` keeps the newest and sets `more`; within the limit `more` is false;
- a time range with no aggregates returns no rows;
- an inverted, empty or too-wide range → 422; a bad `limit` or non-ISO time → 422;
- an unknown tank and another customer's tank both → 404 with the same body;
- service sees any tank; a customer caller is scoped to their own;
- each allowed role (operator, maintenance, admin) can read their own tank;
- on SQLite (no aggregation), the query fails gracefully or returns empty; on PostgreSQL with TimescaleDB, aggregates are correct.

## Out of scope
Any write; filtering by signal_id, quality or other fields; paging by a cursor rather than `[start_time, end_time)`/`limit`; the dashboard UI; special handling for boolean signals (count true vs false separately is not in the response).

## Open questions
None; the spec follows S-100 and mirrors S-091/S-072 patterns.

## PR checklist notes
Title `feat(dashboard): per-minute aggregated readings endpoint (S-118)` (pr-policy has no `backend` scope; backend uses `dashboard`). `Closes #241`. No safety path, no `interfaces/` change, no migration, no new dependency. Needs one approval from a collaborator other than the author.
