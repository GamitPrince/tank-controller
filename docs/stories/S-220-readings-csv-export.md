# S-220: CSV export of a tank's readings over a period

- Story ID: S-220 (issue #464). Component: backend (`backend/`). Review flag: one collaborator other than the author. No safety path, no migration, no new dependency. Part of card P1-23.

## Goal
Take a tank's stored readings for a chosen period out of the system as a CSV file.

## Phase check
Phase 1, read-only. Nothing is stored or sent to a device; no AWS.

## Decisions already made
- ADR-0008 decision 7: CSV export. ADR-0007: per-second readings 90 days, per-minute summaries forever, every computed figure names its calculation version.
- P1-23: values match the stored values exactly, with quality flags; gaps stay gaps.
- S-217: level % and volume computed on read, only from a device's time on the tank. S-078: customer scoping.

- Tech lead, 2 Jan 2027: the layout below (one row per reading), ISO 8601 UTC, and at most 6 hours per second or 31 days per minute.

## Endpoint
`GET /v1/tanks/{tank_id}/readings.csv?from=&to=&resolution=second|minute[&signal=<id>...]` (Unix seconds, `[from, to)`), in `backend/tankapi/readings_export.py`.

## File layout
One row per stored reading (per signal), ordered by time, device, signal. Stored values are written as stored: scaled integers or `true`/`false`, never converted to units.

`second`: `resolution,time_utc,device_id,boot_id,sequence,signal_id,signal_name,signal_list_version,quality,age_ms,value,level_status,level_mm,level_percent,volume_l,table_version,calculation_version`

`minute`: `resolution,time_utc,device_id,signal_id,signal_name,samples,good_samples,worst_quality,min_value,max_value,avg_value,true_samples,level_status,level_mm,level_percent,volume_l,min_level_mm,min_level_percent,min_volume_l,max_level_mm,max_level_percent,max_volume_l,table_version,calculation_version`

The level columns are filled only on radar level rows (signal 1001) and are otherwise empty. A value that does not exist is an empty field, never 0.

- Which resolution: the `resolution` column and the file name (`tank-<id>-<resolution>-<from>-<to>.csv`).
- Time format: ISO 8601 UTC, `2027-01-02T08:30:00Z`; a minute row names the minute's start.
- UTF-8, comma, CRLF line ends, header row always present.

## Longest period
`second`: 6 hours (about 500,000 rows with all 27 signals, within Excel's limit). `minute`: 31 days (about 1.2 million rows with all signals; narrow with `signal` to open it in Excel). Longer asks get 422.

## Acceptance criteria
- A known stored series comes out byte for byte, including quality flags and the calculation version.
- Nothing stored means no row. Readings with no known time are not in any period.
- Only readings of a device's time on this tank; a minute only if it lies wholly in that time.
- Another customer's tank answers as an unknown one (404); overlapping assignments or configurations give 500.

## Test plan
pytest (`backend/tests/test_readings_export.py`), SQLite with a stand-in minute table: failed-sensor rows, a gap, a move between tanks, a period without stored per-second data.

## Files to create or change
`readings_export.py` (new), `level_history.py` (share its helpers), `main.py`, `audit.py` (record every `signal` asked), the test, `backend/README.md`, `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md`.

## Limits to know
- The file is built in a temporary file on the container before it is sent.
- `avg_value` is an average written as a decimal number; SQLite has no minutes.
- An empty file holds only the header; its name still says the resolution.

## Out of scope
The dashboard button, PDF, gap records as rows, acknowledgements and alarms, choosing the resolution automatically, `reading_minutes.py` (S-219).
