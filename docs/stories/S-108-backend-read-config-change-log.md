# S-108: Read a tank's settings change log

- Story ID: S-108 (issue #221).
- Epic: E4, the backend half of P1-18 ("threshold alarms with audit trail") and of P1-04's level configuration. Points: 1. Priority: Should. Component: backend (`backend/`). Review flag: one collaborator other than the author. Not a safety path; `.github/` and `interfaces/` are not touched; no migration; no new dependency.
- The read side that S-101 deferred. S-101 built the append-only `config_changes` table (migration 0010); S-102 and S-103 write it when a person edits a tank's alarm thresholds or level configuration. S-101's "Out of scope" named "an endpoint that reads the change log": this story adds exactly that one read-only endpoint.

## Goal
Give a tank's own people, and our service staff, a way to read back every change made to that tank's settings: who made it, with which role, when (server time), of which kind, and the values before and after. Nothing writes in this story; the endpoint only reads the rows S-102 and S-103 already record.

## Phase check
Phase 1. One read-only endpoint over an existing cloud table. The change log is advisory cloud data about alarm thresholds (S-087) and the level configuration behind the level % and volume display (S-085). **Nothing is sent to a device** and nothing touches trips, interlocks, safe states or the hardwired safety chain (AGENTS.md section 1). No AWS resource, Docker or paid service; the backend still runs locally only.

## Component(s)
Backend (`backend/`), package `backend/tankapi/`.

## Review flags
One collaborator other than the author (`interfaces/` is not touched, so no interfaces review beyond that; not a safety path, so no EE review and no `safety` label).

## Decisions already made
- **S-101:** the `config_changes` schema — `id`, `at_unix_ms` (server time, Unix **milliseconds**), `subject` (the token's `sub`), `role` (`admin` or `service`), `tank_id`, `kind` (`alarm_threshold` or `level_configuration`), `before_row_id`, `after_row_id`, and `before`/`after` (the values as JSON text; either may be empty, never both). `ConfigChangeRow` already maps it in `backend/tankapi/db.py`.
- **S-091, S-078:** a tank's history is scoped by `tank_visible` — service sees every tank; any other caller only their own customer's tanks; an unknown or another customer's tank answers the same 404 so IDs cannot be probed. This endpoint reuses that helper unchanged.
- **ADR-0008 decision 3, S-080:** every service `/v1` request is recorded in `audit_entries` by the middleware; customer callers are not. This route is under `/v1`, so it is covered with no extra code.

## Files to create or change
- `backend/tankapi/config_change_history.py` (new): `GET /v1/tanks/{tank_id}/config-changes` and its router.
- `backend/tankapi/main.py`: include the new router on `v1`, as `alarm_history` is.
- `backend/tests/test_config_change_history.py` (new).
- `backend/README.md`, `docs/stories/README.md`, `CHANGELOG.md`.

## Interfaces touched
None outside the HTTP surface. No change in `interfaces/`, no migration, nothing to a device.

## Acceptance criteria
- `GET /v1/tanks/{tank_id}/config-changes?from=<t>&to=<t>&limit=<n>` returns the `config_changes` rows for the tank whose `at_unix_ms` is in `[from, to)` (`from` included, `to` excluded), newest first (`at_unix_ms` descending, then `id` descending), at most `limit`. `more` is true when older rows in the range were left out by the limit.
- `from` and `to` are Unix **milliseconds**, to match the stored `at_unix_ms` column `[Confirm]` 1. A sane maximum range (`MAX_RANGE_MS`, 31 days) and maximum limit (`MAX_CHANGES`, 1000) mirror `alarm_history`'s `MAX_RANGE_S`/`MAX_EVENTS`. A range that is empty, inverted or wider than the maximum answers 422.
- Each returned row carries `id`, `at` (ms), `subject`, `role`, `kind`, `before_row_id`, `after_row_id`, `before` and `after`. `before` and `after` are the JSON-text columns **parsed into structured JSON values** (objects, not raw strings) `[Confirm]` 2; either may be null (a created change has no `before`, a removal no `after`), never both.
- Scoping is `tank_visible`: service sees every tank; any other caller only their own customer's tanks; an unknown or another customer's tank answers 404 identically.
- Read access matches the alarm-history endpoint `[Confirm]` 3: any of the caller's roles (operator, maintenance, admin) for their own customer's tanks, plus service for all — even though editing (S-101/S-102/S-103) is admin and service only.
- The route is read-only: the router defines only `GET`, so other methods answer 405; nothing in the module writes to the database or sends anything to a device.
- Service requests are recorded in `audit_entries` by S-080's middleware (it wraps all `/v1`); no extra audit code is added here.

## Test plan
pytest on SQLite, and on the local PostgreSQL when `TANKAPI_TEST_DATABASE_URL` is set (S-098); CI runs the `backend` job on SQLite only with the 80% gate. Cases:
- rows of both kinds returned newest first;
- the `[from, to)` boundary (a row at `from` is included, one at `to` is excluded);
- `limit` keeps the newest and sets `more`; within the limit `more` is false;
- a created row (null `before`) and a removed row (null `after`) are shaped right;
- `before`/`after` are parsed to JSON objects, not strings;
- an inverted, empty or too-wide range → 422; a bad `limit` or non-integer path/param → 422;
- an unknown tank and another customer's tank both → 404 with the same body;
- service sees any tank; a customer caller is scoped to their own;
- each allowed role (operator, maintenance, admin) can read their own tank.

## Out of scope
Any write (S-102, S-103 own the edits); removing a threshold; filtering the log by `kind` or by `subject`; paging by a cursor rather than `[from, to)`/`limit`; the S3 Object Lock copy of the audit trail; the restricted database role's grants (S-104 already covers every table); the dashboard UI.

## Open questions
Answered with a recommendation and taken.
1. `[Confirm]` **Units of `from`/`to`.** Unix **milliseconds**, to match the stored `at_unix_ms`. `alarm_history` uses seconds because `alarm_events.unix_time_s` is seconds; `config_changes.at_unix_ms` is milliseconds, so matching the column avoids a hidden ×1000 and keeps the query direct. Recommendation: milliseconds. Taken; stated in the endpoint docstring and here.
2. `[Confirm]` **`before`/`after` shape.** Parse the JSON-text columns into structured JSON values in the response, so the client receives objects rather than escaped strings. The columns are written by `json.dumps` (S-101), so they always parse. Recommendation: parse them. Taken.
3. `[Confirm]` **Who may read.** Any of the caller's roles for their own customer's tanks (operator, maintenance, admin), plus service for all — the same read access as the alarm-history endpoint, even though editing is admin/service only. The change log is advisory history an operator may want to see; it exposes no secret. Recommendation: match alarm history. Taken.

## PR checklist notes
Title `feat(dashboard): read a tank's settings change log (S-108)` (pr-policy has no `backend` scope; backend uses `dashboard`). `Closes #221`. No safety path, no `interfaces/` change, no migration, no new dependency. Needs one approval from a collaborator other than the author.
