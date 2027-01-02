# S-215: Complete the daily write-once audit copy

- **Story ID:** S-215 (issue #456). Points: 2
- **Status:** asked for on 2 Jan 2027; the way of the check chosen the same day. Built
- **Component:** backend (`backend/`) and `infrastructure/terraform/`, title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path

## Goal

The daily write-once copy holds every record of who did or changed what, and is checked against the database (ADR-0008 decision 4). S-209 named the gap: only `audit_entries` was copied.

## Phase check

Phase 1, read-only for plant data. Nothing is sent to a device. Nothing is deployed and nothing is applied on AWS.

## Decisions

- **ADR-0008 decision 4:** append-only table and a daily write-once copy.
- **One object per UTC day and table,** all under `audit-`: `audit-<date>.jsonl` (`audit_entries`, as before), `audit-config-changes-<date>.jsonl` (settings, claims, limits) and `audit-alarm-acknowledgements-<date>.jsonl`. All columns, one row per line, chosen by `at_unix_ms`.
- **The check runs in the daily job, before and after** (chosen on 2 Jan 2027). A copy that is there is compared with the database; a new one is read back after writing.
- **A copy that differs is not written again.** The job fails for that day, on every run while the day is among the last 7.
- **A column added later is no difference** while it is empty in the old rows, so a migration does not fail the next 7 days.
- **New rights of the `audit-copy` role:** `s3:GetObject` on `audit-*`, and `s3:ListBucket` on the audit bucket, without which S3 answers a missing object with "access denied". Until now the role could only add objects (S-201). It still cannot delete or unlock.

## Files to create or change

`backend/tankapi/audit_copy.py`, `backend/tests/test_audit_copy.py`, `backend/README.md`, `infrastructure/terraform/iam.tf`, `infrastructure/terraform/tests/parts.tftest.hcl`, `infrastructure/README.md`, `PROJECT-STATUS.md`, `CHANGELOG.md`, `docs/stories/README.md`.

## Interfaces touched

None.

## Acceptance criteria

1. Each finished day of the last 7 has one object per table that has rows on it.
2. A row added, changed or missing against an existing copy fails the day, and nothing is written.
3. A new copy that does not read back as written fails the day.
4. The same day again writes nothing. One table or day that fails does not hold up the others.
5. The backend's database role needs no new right. Coverage at least 80 %.

## Test plan

pytest with moto as S3, on SQLite and PostgreSQL. `terraform test` in CI.

## Out of scope

- Logins in the audit trail (a later story).
- Checking days older than 7, and a command to check by hand.
- An alarm when the job fails: today its log says so.
- `alarm_events`: the server's own judgements, not what a person did.

## Limits

The first copy of a day trusts the database: a change before it is made is not seen.

## Open questions

None.

## PR checklist notes

Branch `feature/S-215-audit-copy-complete`, title `feat(dashboard): complete the daily audit copy (S-215)`, `Closes #456`, label `story`. No merge by the agent.
