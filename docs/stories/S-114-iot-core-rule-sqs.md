# S-114: IoT Core rule, SQS queue and queue consumer

**Story ID:** S-114  
**GitHub issue:** #233  
**Component:** backend (dashboard scope in pr-policy)  
**Phase check:** Phase 1. Receive-only; the controller is send-only (ADR-0004 decision 1). No command path.  
**Review flags:** One non-author collaborator approval required. No safety paths touched.

---

## Goal

Route MQTT batch messages published to `tank/{device_id}/records` on the AWS IoT Core broker to an Amazon SQS queue, then consume those messages in a backend queue consumer that calls `ingest_message` and stores them in the database.

---

## Decisions already made

- Managed queue service for Phase 1 is AWS SQS (ADR-0004 decision 2, ADR-0007).
- Managed AWS services, no VPN (ADR-0007).
- Region: `ap-southeast-2` (matches IoT Core and Cognito, ADR-0007).
- IoT Core as broker; MQTT over TLS on `tank/{device_id}/records` (ADR-0004 decisions 7, 11).
- Backend already has `ingest_message(session, topic, payload, clock)` to decode and store one message (S-071).
- No Terraform in Phase 1; AWS resources created by CLI and credentials go to `C:\Users\ENWS04 H\Tank-Ai\iot-credentials\`, never committed (ADR-0005 rule 9).

---

## Decisions made in this story

1. **Queue names:** `tank-ai-ingest` (main) and `tank-ai-ingest-dlq` (dead-letter).
2. **Queue configuration:** VisibilityTimeout 300 s (5 min), MaxReceiveCount 4 (5th attempt → DLQ).
3. **IoT Core rule name:** `tank_records_to_sqs` — routes topic `tank/+/records` via topic rule SQL to SQS.
4. **IoT Core rule action:** SQS `SendMessage` to the queue ARN; IAM role `tank-ai-iot-sqs-role`.
5. **Consumer function:** `consume_once(sqs_client, queue_url, session_factory, clock=None)` in `backend/tankapi/consumer.py` — polls SQS with WaitTimeSeconds 20, processes each message, deletes on success. `clock` defaults to `datetime.now(timezone.utc)`.
6. **Message format:** IoT Core topic rule sends SQS message body as JSON: `{"topic": "tank/...", "payload": "base64-encoded CBOR bytes"}`. Consumer base64-decodes and passes to `ingest_message`.
7. **Failure mode:** A message that causes `ingest_message` to raise stays in the queue (not deleted) for the DLQ or retry.
8. **Entry point:** `run_consumer(queue_url, database_url)` loops `consume_once` forever with exponential backoff on errors (1 s → 10 s).
9. **Dependencies:** `boto3>=1.35` (runtime), `moto[sqs]>=5` (test only, mocks SQS without real AWS calls).

---

## Files to create or change

| Path | Change |
|---|---|
| `docs/stories/S-114-iot-core-rule-sqs.md` | This spec (new) |
| `backend/tankapi/consumer.py` | Queue consumer (new) |
| `backend/tests/test_consumer.py` | Consumer tests (new) |
| `backend/env.example` | Env variable template, no real values (changed) |
| `backend/requirements-dev.txt` | Add `moto[sqs]>=5` (changed) |
| `CHANGELOG.md` | New entry under `[Unreleased]` (changed) |
| `docs/stories/README.md` | New row for S-114 (changed) |

No `backend/tankapi/ingest.py` change (pure function already exists).  
No Alembic migration.  
No CI change (existing pytest runs `consumer.py` tests automatically).

---

## Interfaces touched

None. No change to `interfaces/signals-v1.yaml`, `records.cddl` or any shared schema.

---

## Acceptance criteria

1. `aws sqs list-queues --region ap-southeast-2` shows both `tank-ai-ingest` and `tank-ai-ingest-dlq` queues.
2. `aws iot describe-topic-rule --rule-name tank_records_to_sqs` shows the rule exists, SQL is `SELECT * FROM 'tank/+/records'`, action SQS with correct queue ARN, IAM role is `tank-ai-iot-sqs-role`.
3. `backend/tankapi/consumer.py` exists with `consume_once(sqs_client, queue_url, session_factory, clock=None)` and `run_consumer(queue_url, database_url)` functions.
4. `backend/tests/test_consumer.py` tests:
   - A valid IoT Core JSON message is decoded (base64 payload), `ingest_message` called, message deleted on success.
   - A message where `ingest_message` raises is not deleted (stays for DLQ/retry).
   - An empty queue returns without error.
   - 80%+ line coverage on `consumer.py`.
5. `backend/env.example` documents `TANKAPI_SQS_QUEUE_URL` and existing `TANKAPI_DATABASE_URL`.
6. `backend/requirements-dev.txt` includes `moto[sqs]>=5`.
7. `python -m pytest backend/tests/test_consumer.py -v` passes (all consumer tests).
8. `C:\Users\ENWS04 H\Tank-Ai\iot-credentials\sqs.env` holds the real queue URL — not committed.

---

## Test plan

- All acceptance criteria above verified manually against the live SQS queue.
- Unit tests on SQLite + moto SQS (no real AWS calls): `python -m pytest tests/test_consumer.py -v` in `backend/`.
- Smoke test (manual):
  - Publish a test CBOR batch to IoT Core on `tank/test-device-1/records`.
  - Verify the message appears in SQS.
  - Run `consume_once` once.
  - Verify the message is deleted from SQS.
  - Verify the records are in the database (query `SELECT COUNT(*) FROM records WHERE device_id='test-device-1'`).

---

## Out of scope

- Terraform for SQS, IoT Core rule, or IAM roles (they are created by CLI in this story).
- Docker image or backend deployment (separate stories).
- Cognito authentication for the queue consumer (Phase 1 uses CLI credentials only).
- Per-device message signing or encryption (MQTT over TLS is enough in Phase 1).
- Queue monitoring, alarms or dead-letter analysis (Phase 2+).
- Scale testing or throughput benchmarks.

---

## Open questions

None; all decisions above are confirmed by ADR-0007's three cleared gates.

---

## PR checklist notes

- [ ] Title: `feat(dashboard): IoT Core rule, SQS queue and queue consumer (S-114)`
- [ ] `Closes #233`
- [ ] No secrets or private keys committed.
- [ ] `backend/env.example` reviewed: no real queue URL.
- [ ] `backend/consumer.py` and `test_consumer.py` tested on SQLite + moto; 80%+ coverage.
- [ ] `CHANGELOG.md` updated.
- [ ] `docs/stories/README.md` updated.
- [ ] EE approval: not applicable (backend/cloud story, no safety paths).
- [ ] Bench test: not applicable (local unit tests only).
