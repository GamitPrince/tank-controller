# S-194: The archive and audit buckets

- **Story ID:** S-194 (issue #ISSUE). Points: 2.
- **Status:** approved by the tech lead on 31 Dec 2026, with a lock of 1 day for the audit copy in test. Built
- **Component:** `infrastructure/`, one amendment in `docs/adr/`. Title scope `dashboard`, as in S-192 and S-193
- **Review flags:** one approval from a collaborator other than the author. It amends an accepted ADR. Not a safety path; `interfaces/` and `.github/` are not changed.

## Goal

The Terraform files describe the two write-once buckets: the raw archive with every original message, and the daily copy of the audit trail. The backend gets the right to add objects to them, and nothing more. This is step 4, the last one, of the AWS data path ([S-191](S-191-aws-data-path.md)).

Nothing is applied, no AWS account is touched and nothing is paid for.

## Phase check

Phase 1, read-only for plant data. It only stores what the devices have sent. Nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-191, approved 31 Dec 2026:** write-once buckets with versions, encryption, no public access and encrypted connections only. Nothing expires. Only the backend writes the archive. The archive's lock: governance mode, 10 years in live, 1 day in test.
- **S-117:** the audit copy's lock is compliance mode, 365 days.
- **ADR-0007 decision 5 and 8:** the archive is kept forever, and data is encrypted at rest. **ADR-0008 decision 4:** the daily audit copy is write-once.
- **ADR-0009:** test and live are separate; each has its own AWS account (S-191).

## Design

| | Raw archive | Audit copy |
|---|---|---|
| Name | `tank-ai-archive-<environment>-<account ID>` | `tank-ai-audit-<environment>-<account ID>` |
| Lock in live | Governance, 3650 days | Compliance, 365 days |
| Lock in test | Governance, 1 day | Compliance, 1 day |
| The backend may add | `raw/*` and `refused/*` | `audit-*` |

**The same for both:**

- **Write-once** (S3 Object Lock), switched on when the bucket is made. It also keeps every version, and neither can ever be turned off again. When the lock of an object ends, the object stays: nothing deletes it by itself.
- **Encrypted** with S3's own keys, free of charge. **Not public,** all four blocks on. **Encrypted connections only,** by a rule on the bucket.
- **Terraform cannot empty a bucket.** S3 refuses to delete a bucket that still holds something.

**The two modes.** In compliance mode nobody can delete an object before its time, not even the owner of the account. In governance mode it takes a right of its own, which no role in these files has. The owner of the account can give it, for example when a customer leaves.

**The backend's right** is one action, `s3:PutObject`. It cannot read, list, delete or unlock, and it cannot choose another lock for an object. A message that arrives twice becomes a second version of the same object; the first stays as it was.

**IoT Core gets no right on a bucket.** ADR-0007 decision 6 still says that it hands each message to the archive too. The amendment: IoT Core hands it to the queue only, and the backend archives the original bytes before it stores the scans. Nothing is lost while the backend is down, because the message waits in the queue. Reason: the trim needs the key under which a message was archived, and a second copy would double the largest cost.

**The backend's code is not changed.** S3 accepts an object into a locked bucket only with a checksum. The pinned `boto3` 1.35.99 sends one by itself; this was checked with the backend's own archive code against a local server.

**The manual steps go.** `infrastructure/audit-bucket-setup.md` is deleted, because Terraform replaces it. It still named Sydney.

## Files to create or change

| File | Change |
|---|---|
| `infrastructure/terraform/s3.tf` (new) | The two buckets |
| `infrastructure/terraform/iam.tf`, `outputs.tf` | The backend's right; the names of the buckets |
| `infrastructure/terraform/tests/buckets.tftest.hcl` (new) | The tests below |
| `infrastructure/audit-bucket-setup.md` | Deleted |
| `infrastructure/README.md` | The buckets, and what their locks mean for the tech lead |
| `docs/adr/ADR-0007-cloud-architecture.md` | The amendment to decision 6 |
| `backend/env.example` | The names of the buckets, only comments and example values |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md`, `S-191-aws-data-path.md` | This story; S-193 becomes Done |

About 250 added lines without the documents, 110 of them Terraform and 140 tests.

## Interfaces touched

None.

## Acceptance criteria

1. Both buckets are write-once with the modes and times of the table, in test and in live.
2. Both are encrypted, not public, and refuse unencrypted connections. No rule lets anything expire, and Terraform may not empty them.
3. The backend may add objects under the three prefixes above, and has no other right on a bucket. The topic rule has none.
4. ADR-0007 says who writes the archive.
5. `infrastructure/check.sh` passes, on a PC and in the pull request.

## Test plan

- **Automatic:** Terraform's own tests with a mocked AWS.
- **By hand:** each rule is broken on purpose once, and the check has to fail. The result is written here.
- **Already tried:** a draft passes format, validate and all 14 tests, four of them new, in a temporary folder.
- **Not testable without an account,** and so among the first things to test there: the backend writes into both locked buckets, a deletion is refused, and an unencrypted connection is refused.
- **Bench:** not needed.

## Out of scope

- Several messages in one object, and cheaper storage for old objects. Decision 4 of S-191: a story before roughly 20 devices are connected.
- Reading the archive back, and a second copy in another region.
- An alarm when the daily audit copy fails. Today the backend only logs it.
- The containers, which will get the names of the buckets as settings.

## Open questions

1. **May the audit copy's lock in the test environment be 1 day?** Approved. S-117 says 365 days and does not speak of a test environment. With 365 days nobody could clear the test bucket for a year, except by closing the test account.

## Results

On 31 Dec 2026, on a Windows PC, without an AWS login:

- **`check.sh`:** passes, 14 tests, four of them new.
- **Broken on purpose:** 23 faults, one at a time in a copy, and each made a test fail. Locks: the other mode, a wrong time in live or in test (4). Buckets: no lock, Terraform may empty them, each of the four blocks on public access off, other keys, unencrypted connections, a rule that lets everybody in, a name without the environment, a rule that lets objects expire. Rights: the backend may delete, unlock, read, do everything, or write outside its prefixes; the topic rule may write to a bucket. The rule for expiry was not noticed at first, so a check was added.
- **Backend:** 828 passed, 358 skipped, 96 % line coverage. Only comments and an example value in `env.example` changed.

## PR checklist notes

Branch `feature/S-194-archive-and-audit-buckets`, title `feat(dashboard): add the archive and audit buckets (S-194)`, `Closes` the issue once it exists. No `safety` label. S-195 (the procedure for our own CA) changes the same status files; whichever is merged second takes `develop` in first. No merge and no auto-merge by the agent.

## Sources

Read on 31 Dec 2026. Amazon S3 User Guide: [Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html), [managing it](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock-managing.html), [encrypted connections only](https://docs.aws.amazon.com/AmazonS3/latest/userguide/example-bucket-policies.html), [encryption](https://docs.aws.amazon.com/AmazonS3/latest/userguide/default-bucket-encryption.html), [public access](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html). [PutObject and its checksum](https://docs.aws.amazon.com/AmazonS3/latest/API/API_PutObject.html), [the rights of S3](https://docs.aws.amazon.com/service-authorization/latest/reference/list_amazons3.html). Terraform provider 6.75.0: [bucket](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/s3_bucket), [its lock](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/s3_bucket_object_lock_configuration).
