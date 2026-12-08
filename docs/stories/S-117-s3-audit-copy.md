# S-117: Daily S3 Object Lock audit copy

**Goal:** Daily scheduled job writes `audit_entries` table to write-once S3 with Object Lock, satisfying ADR-0008 decision 4 (append-only audit trail + daily write-once S3 copy with Object Lock).

**Phase:** 1 — infrastructure only, no customer data.

**Components:** Backend (FastAPI), AWS S3.

**Review flags:** One non-author collaborator approval.

**Decisions already made:**
- ADR-0008 decision 4: audit trail = append-only table + daily write-once S3 copy (Object Lock).
- S-079: `audit_entries` table created with append-only triggers.
- S-104: `tankapi_backend` role limited to INSERT and SELECT on `audit_entries`.

**Files to create or change:**
- `backend/tankapi/audit_copy.py` (new) — query `audit_entries`, write JSONL to S3, track last copy timestamp.
- `backend/tests/test_audit_copy.py` (new) — mock S3 and session, test copy logic, 80%+ coverage.
- `backend/requirements.txt` — add APScheduler (or simpler `schedule` library).
- `backend/env.example` — add `TANKAPI_AUDIT_COPY_ENABLED`, `TANKAPI_AUDIT_COPY_S3_BUCKET`, `TANKAPI_AUDIT_COPY_S3_REGION`, `TANKAPI_AUDIT_COPY_SCHEDULE_HOUR`.
- `infrastructure/audit-bucket-setup.md` (documentation) — AWS CLI steps to create bucket with Object Lock. Originally added at `.github/workflows/audit-bucket-setup.yml`; moved in S-144 because GitHub treated it as a workflow and failed it on every push.

**Interfaces touched:** None (S3 bucket is external).

**Acceptance criteria:**
1. ✓ `audit_copy.py` exports `copy_audit_to_s3(session, s3_client, bucket_name, date=None)`.
   - Queries `audit_entries` where `created_at >= date` (default: today - 1 day, UTC).
   - Encodes entries as JSONL to S3: `s3://{bucket}/audit-{date}.jsonl` (e.g. `audit-2026-12-02.jsonl`).
   - On second run same day, only new entries are copied (no duplicates).
   - Returns `(rows_copied, s3_key)`.
2. ✓ `audit_copy.py` exports `start_audit_copy_scheduler(database_url, s3_config)`.
   - Uses APScheduler with daily trigger at configured UTC hour (env `TANKAPI_AUDIT_COPY_SCHEDULE_HOUR`, default 2 AM).
   - Logs each run and row count.
   - Gracefully handles missing bucket (logs warning, does not crash).
3. ✓ Tests: 80%+ coverage, mock S3 and session, verify JSONL format, verify idempotence.
4. ✓ Dependencies added to `requirements.txt`.
5. ✓ `.env.example` updated with scheduler config.
6. ✓ Optional: `infrastructure/audit-bucket-setup.md` documents S3 bucket creation with Object Lock (Compliance mode, 365-day retention).

**Test plan:**
- Unit: mock boto3 S3 client, mock SQLAlchemy session with `audit_entries` rows.
  - Test: entries copied to S3 as JSONL, one entry per line, with `id`, `created_at`, `service_user_id`, `method`, `path`, `status`.
  - Test: second call same day copies only new entries.
  - Test: third call next day copies all entries from that day onward.
- Simulator or local: not applicable (scheduler is infrastructure).

**Out of scope:**
- Terraform for S3 bucket (manual setup or separate story).
- Cognito user assignment (S-075 onwards).
- S3 lifecycle policies or Glacier transitions (Phase 2).
- Real S3 integration test (uses mock only).

**Open questions:**
- [Confirm] Scheduler runs in the backend application context (FastAPI startup hook) or standalone agent? → Runs in backend startup, no separate agent.
- [Confirm] S3 bucket created manually or by Terraform? → Manual or separate story; this story documents steps.
- [Confirm] JSONL format with all columns from `audit_entries` or redacted? → All columns (service staff have access to audit table).

**PR checklist notes:**
- Closes #239.
- All acceptance criteria met and tested on local PostgreSQL.
- 80%+ coverage on new code.
- No secrets in env.example (placeholder values only).
