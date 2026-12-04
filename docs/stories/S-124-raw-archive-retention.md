# S-124: Raw archive and readings retention

- Story ID: S-124 (issue #253).
- Epic: E4 (P1-20). Points: 3. Priority: Should. Component: backend (`backend/`). Review flag: one collaborator other than the author. Not a safety path; `.github/` and `interfaces/` are not touched. One new migration (`0012`), no new dependency.

## Goal
Complete ADR-0007 decision 5 after S-100. Every accepted batch message's original bytes are kept in a raw archive forever, and the per-reading rows in `readings` are trimmed after 90 days, but only for scans whose original message is in that archive, so nothing is ever lost.

## Phase check
Phase 1, read-only for plant data. A storage interface, one migration, a maintenance function, tests and documentation: no endpoint change, nothing is sent to a device, no dashboard UI. Local only: the filesystem archive is what development and tests use; the S3 archive is code with a mocked client and is never run against a real bucket. No cloud account or resource is opened or created (AGENTS.md section 11, ADR-0007 gates).

## Decisions already made
- **ADR-0007 decision 5:** raw archive of every original record forever, per-minute summaries forever, per-second readings 90 days; a deep check on older detail reloads records from the archive; per-second detail is dropped only after the raw archive holds the originals.
- **ADR-0007 decision 6:** the raw archive is file storage, not the readings database.
- **S-100 [Confirm] 1:** until the archive exists, `scan_records`, `readings` and `gap_records` are kept forever as its stand-in. **S-100 [Confirm] 2:** `alarm_events` references `scan_records.id`, so scans are never deleted.
- **S-104:** the backend role `tankapi_backend` never gets DELETE.
- **S-117:** the daily audit copy takes an injected boto3-style client and calls `put_object`; S-124 follows the same pattern.
- **S-071:** a database failure in ingest is raised so the queue delivers the message again; a refusal is a result.

## Files to create or change
- `backend/tankapi/raw_archive.py` (new): the `RawArchive` interface (`put(key, payload)`), `FileArchive` (a directory), `S3Archive` (an injected S3 client and bucket), `archive_key(device_id, payload, received_s)` and `archive_from_env()`.
- `backend/tankapi/ingest.py`: an optional `archive`; when given, an accepted message is archived before it is stored and its key goes to the store.
- `backend/tankapi/store.py`, `backend/tankapi/db.py`: `scan_records.archive_key`, set on each new scan.
- `backend/migrations/versions/0012_scan_archive_key.py` (new): the nullable `archive_key` column.
- `backend/tankapi/trim.py` (new): `trim_readings(session, now_s, keep_days=90)` and a `main()` run by the table owner.
- `backend/tankapi/consumer.py`: the consumer passes `archive_from_env()` to ingest.
- `backend/tests/test_raw_archive.py`, `backend/tests/test_trim.py` (new); `backend/tests/test_db_migrations.py` if it lists columns.
- `backend/env.example`, `docs/stories/README.md`, `CHANGELOG.md`.

## Interfaces touched
`interfaces/` is not changed. No endpoint and no OpenAPI change. One migration adding a nullable column.

## Acceptance criteria
1. An accepted message's exact payload bytes are written to the archive under `raw/<device>/<YYYY>/<MM>/<DD>/<sha256>.cbor` (UTC date of receipt, device ID percent-encoded with `.` encoded too, so no key can leave its folder), before any record is stored. The same bytes again give the same key, so redelivery overwrites with identical content.
2. A refused message is not archived. If the archive write fails, the error is raised and nothing is stored, so the queue delivers the message again.
3. Each new scan stores the key of the message that brought it in `scan_records.archive_key`; a duplicate scan keeps the key it already has. Without an archive, the key stays NULL.
4. `FileArchive` writes through a temporary file and a rename, so a reader never sees half a message. `S3Archive` calls `put_object(Bucket, Key, Body)` on the injected client; it is tested with a mock only.
5. `archive_from_env()` returns a `FileArchive` when `TANKAPI_RAW_ARCHIVE_DIR` is set, an `S3Archive` when `TANKAPI_RAW_ARCHIVE_S3_BUCKET` is set (boto3 client made only then), and `None` otherwise.
6. `trim_readings` deletes the `readings` rows of scans whose time is known, whose Unix time is more than 90 days before `now_s`, and whose `archive_key` is set. It returns the count. A second run deletes nothing. `scan_records`, `gap_records`, `reading_samples`, `alarm_events` and every scan without an archive key or without a known time are untouched.
7. `PYTHON=python bash scripts/ci/run-component.sh backend` passes at 80% or more, with and without `TANKAPI_TEST_DATABASE_URL`.

## Test plan
pytest locally on Windows (Git Bash), on SQLite and, with `TANKAPI_TEST_DATABASE_URL` set, on the local PostgreSQL. The archive tests use `tmp_path` and a mock S3 client; no AWS call is made. No bench test.

## Out of scope
A tool to reload records from the archive (ADR-0007 consequence, a later story); IoT Core writing the archive itself (decision 6, with the cloud); trimming `scan_records` or `gap_records`; scheduling the trim (run by hand or by the deployment's scheduler); granting DELETE to `tankapi_backend`; per-customer retention; any bucket, Object Lock or lifecycle settings; any cloud account.

## Open questions [Confirm]
1. **Where the archive is written.** ADR-0007 decision 6 has IoT Core hand each message to the archive. Until the cloud exists, the backend writes it at ingest, so the local path is tested end to end. Recommended: keep both possible; when IoT Core archives too, the backend's copy can be switched off by leaving both settings unset.
2. **Which scans may be trimmed.** Only scans with an `archive_key`. Scans stored before S-124 (or with no archive configured) have none and stay forever, as S-100 [Confirm] 1 promised. Time-unknown scans have no age and stay too.
3. **Who runs the trim.** It deletes, and S-104 never grants DELETE to `tankapi_backend`, so the trim runs as the table owner, like migrations: `TANKAPI_TRIM_DATABASE_URL=... python -m tankapi.trim`. The grants file is not changed.
4. **Readings endpoint after the trim.** `GET /v1/devices/{id}/readings` returns no readings for a trimmed scan's time; older detail comes from `reading_minutes` (S-118) or the archive. Its gaps are still reported.
5. **Refused messages.** Not archived (a dead-letter store is its own story). Quota refusals are therefore not kept either.

## PR checklist notes
Title `feat(dashboard): raw archive and readings retention (S-124)`, branch `feature/S-124-raw-archive-retention`, `Closes #253`. The `dashboard` scope follows S-066's [Confirm] 1. No `safety` label.
