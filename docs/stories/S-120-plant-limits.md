# S-120: Per-plant/tank limits (quota enforcement)

**Story ID:** S-120  
**Goal:** Customers define per-plant and per-tank quota limits (max devices, max records/day); backend enforces limits on ingest. Phase 1 quota enforcement.  
**Phase:** Phase 1 — read-only monitoring  

## Component(s)

- Backend (FastAPI, `backend/tankapi/`)
- Database schema (SQLAlchemy, Alembic)

## Review flags

- One non-author collaborator approval required
- Not a safety story (EE approval not required)

## Decisions already made

- ADR-0007: multi-tenant cloud, per-plant and per-tank limits are customer-scoped
- ADR-0008: backend checks every `/v1` request with Cognito-style token verification
- S-073, S-074: ownership model (customer > plant > tank > device)
- S-079, S-080: audit trail for all service-staff requests

## Files to create or change

**New:**
- `backend/tankapi/limits.py` — limit enforcement logic and endpoints

**Update:**
- `backend/tankapi/db.py` — add `limits` JSON field to `Plant` and `Tank` models
- `backend/tankapi/ingest.py` — check limits before storing readings
- `backend/tankapi/main.py` — add `/v1/plants/{plant_id}/limits` and `/v1/tanks/{tank_id}/limits` endpoints
- `backend/migrations/versions/` — new Alembic migration for the `limits` column
- `backend/tests/test_limits.py` — new test module

## Interfaces touched

**New endpoints:**
- `POST /v1/plants/{plant_id}/limits` — set plant limits (max_devices, max_records_per_day)
- `GET /v1/plants/{plant_id}/limits` — retrieve plant limits
- `POST /v1/tanks/{tank_id}/limits` — set tank limits (max_devices, max_records_per_day)
- `GET /v1/tanks/{tank_id}/limits` — retrieve tank limits

**Ingest:**
- `ingest.py` checks reading count before storing in one transaction; returns 429 if over daily limit

## Acceptance criteria

1. ✓ Customer can set and retrieve per-plant limits (max_devices, max_records_per_day)
2. ✓ Customer can set and retrieve per-tank limits (max_devices, max_records_per_day)
3. ✓ Backend rejects an ingest when per-plant daily record count exceeds limit (HTTP 429)
4. ✓ Backend rejects an ingest when per-tank daily record count exceeds limit (HTTP 429)
5. ✓ Limits are per-customer, isolated (customer A cannot see or modify customer B's limits)
6. ✓ Limit counters reset daily (UTC 00:00)
7. ✓ Endpoints require Cognito token with correct customer scope
8. ✓ All ingest rejections are logged to audit trail

## Test plan (local SQLite + Postgres opt-in)

**SQLite tests (run in CI):**
- Set limits on a plant, verify retrieval
- Get default limits when not set (10,000 devices; 10M records/day)
- Reject ingest when plant records/day over limit
- Reject ingest when tank records/day over limit
- Different customer cannot set another customer's limits (403)
- Limits reset daily
- Audit trail records rejections

**Postgres tests (opt-in with `TANKAPI_TEST_DATABASE_URL`):**
- Same as SQLite
- Concurrent ingest from two devices on same plant; counter increments safely

**Bench:**
- Not required for Phase 1

## Out of scope

- Per-device limits
- Per-signal limits
- Usage analytics or reporting
- Warnings before hitting limit
- Grace periods or burst allowance
- Rate limiting per customer/plant/device

## Open questions

`[Confirm]` — Are the default limits (10,000 devices; 10M records/day) acceptable, or should they be configurable?  
`[Confirm]` — Should exceeded limits trigger an alert to the customer, or only appear in the audit trail?  
`[Confirm]` — Should individual device limits be added in Phase 1, or deferred to Phase 2?

## PR checklist notes

- [ ] Spec requirements met
- [ ] Endpoints accept auth token and check customer ownership
- [ ] Ingest rejects over limit
- [ ] Tests pass at or above 80% coverage
- [ ] Postgres tests pass locally (opt-in) and SQLite in CI
- [ ] Audit trail logs all rejections
- [ ] No secrets or env vars
- [ ] CHANGELOG.md updated
- [ ] Squash merge, not stacked
