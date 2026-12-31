# S-191: The AWS data path, as code

- **Story ID:** S-191 (issue #407). Points: 3 for this story, about 9 with the three that follow.
- **Status:** approved by the tech lead on 31 Dec 2026, with all recommendations below. S-191 is done, step 2 is [S-192](S-192-terraform-validates.md), step 3 is [S-193](S-193-device-to-queue.md), step 4 is [S-194](S-194-archive-and-audit-buckets.md)
- **Component:** backend (`backend/`), later `infrastructure/`. Title scope `dashboard` (S-066 [Confirm] 1; there is no scope for infrastructure, and S-116 used this one)
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` is not changed. `.github/` only in step 2.

## Goal

A device's message gets from AWS IoT Core into the database, and no message is lost on the way when one part fails.

This is code only. It is checked on the development PC. Nothing is applied, no AWS account is touched and nothing is paid for.

## Phase check

Phase 1, read-only for plant data. Data flows from the device to the cloud only. The device policy allows a device to publish on its own topic and nothing else: it cannot subscribe or receive, so nobody can send it a command. Nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **ADR-0004:** topic `tank/{device_id}/records`, a batch of five scans every 5 s, delivered at least once.
- **ADR-0005:** our own offline CA. Each device publishes only to its own topic. No key or certificate in the repository.
- **ADR-0007:** IoT Core with our CA, a managed queue, a raw archive kept forever, Mumbai, encryption at rest. Gate 3 is open, so nothing is deployed.
- **ADR-0009:** Terraform, separate test and live copies, state locked with S3's own lock file.
- **S-124 and S-186:** the backend archives a message before it stores it. A reading is deleted from the database only once its scan has an archive key.

## What was found

Read in the code and checked against the AWS and Terraform documentation on 31 Dec 2026.

**In the Terraform files.** They have never been run: all 18 runs of the workflow stopped before the first step, most likely because it uses actions that this repository blocks.

| Finding | Effect |
|---|---|
| The CA resource uses a wrong argument name and lacks a required one | `terraform validate` cannot pass, although S-116 says it does |
| The rule's role may only be used under a condition that AWS does not document (`iot:RootCA`) | No message could reach the queue |
| No topic rule, no device policy, no archive bucket | The path does not exist |
| S-114 planned the rule as `SELECT *` | It would send raw bytes. `consumer.py` expects JSON with topic and base64 |
| The queue accepts messages from the IoT service of **any** AWS account | A stranger could fill our queue |
| The backend's role may not write to any bucket | Archiving fails, and so does every message |
| `state.tf` manages the bucket that its own state is in, and a DynamoDB lock table | The first `apply` fails. The lock table goes against the decision of 26 Nov 2026, and Terraform has marked that way as outdated |
| Sydney is the default region. The provider's lock file is missing. `terraform.tfstate` and `tfplan` are not ignored by Git | Wrong region, different versions on each PC, a risk of publishing state |

**In the backend:**

| Finding | Effect |
|---|---|
| One failing message stops the up to 9 others fetched with it | They wait 5 minutes and move towards the dead-letter queue |
| If the database is away for 15 minutes, every message fetched meanwhile has failed 3 times | Good messages land in the dead-letter queue |
| **A refused message is deleted and kept nowhere,** only logged | Its scans are lost, because the device already has its confirmation. Example: a tank over its daily limit |
| A number above 2^63 fails in the database at every delivery | Ends in the dead-letter queue |
| Without an archive setting the consumer runs and archives nothing | The original is lost, and the trim never deletes |
| Sydney is fixed in `consumer.py` and is the fallback in `main.py` | Wrong region |
| No PostgreSQL driver in the production image, and no start command for the consumer | It cannot run |

## Design

### The way of a message

1. **IoT Core** accepts the device by its certificate, which our CA signed.
2. **The rule** `tank_records_to_sqs` turns the message into JSON: `SELECT topic() AS topic, encode(*, 'base64') AS payload FROM 'tank/+/records'`. If the queue refuses it, it goes to a separate queue for rule errors.
3. **The queue** keeps it until the backend has dealt with it.
4. **The consumer** archives the original bytes, stores the scans, and only then deletes the message.

### The consumer (S-191)

- **Each message succeeds or fails alone.** A failure is logged and the next message is handled.
- **If the database is away,** the consumer stops fetching until it answers again. The messages wait in the queue without using up their tries.
- **A refused message is kept** in the archive under `refused/`, with the same key layout, and then deleted from the queue. No scan points to it, so the trim is not affected.
- **A number that does not fit the database refuses the message,** with a clear reason. Unlike an impossible time (S-189), it has no "not known". Our firmware sends uptime and sequence as 32-bit numbers, so only a broken sender can cause it.
- **It does not start** without a queue, a region, a database and an archive.
- Start command: `python -m tankapi.consumer`. Region: `TANKAPI_SQS_REGION`. Calls to AWS get short time limits, so that 10 messages fit into the 5 minutes below even when S3 does not answer.

### The queue

| Setting | Now | New | Why |
|---|---|---|---|
| Hidden while being handled | 5 min | 5 min | 10 messages need about 1 s (S-190: 55 ms each) |
| Tries before the dead-letter queue | 3 | 5 | 25 minutes, for example while S3 is away |
| Kept in the queue | 4 days | 7 days | A backend that is down over a long weekend loses nothing |
| Kept in the dead-letter queue | 14 days | 14 days, the maximum | AWS counts from the first arrival, so at least 7 days are left to look at it |
| Encryption | Not stated | On, with SQS's own keys | ADR-0007 decision 8, free |
| Who may send | IoT of any account | Only our rule's role | |

### The devices

- **Our CA** is registered in the mode that needs no proof with the CA key, so the key stays offline. The certificate is given to Terraform from outside the repository.
- **A device registers itself at its first connection** (ADR-0007 decision 3). AWS checks the CA's signature, names the device after its certificate, attaches the policy and activates it. The very first attempt may be refused, and the board tries again by itself.
- **One policy for all devices.** The device ID is taken from the certificate. Allowed: connect under this ID, publish on `tank/<this ID>/records`.
- **To block a device,** deactivate its certificate. Never delete it: a deleted one would register itself again.

### The raw archive

After 90 days it is the only copy of the readings.

- **Write-once bucket** (S3 Object Lock) with versions, encryption, no public access and encrypted connections only. Nothing expires.
- The backend may only add objects. It cannot read, delete or unlock them.
- **The bucket for the daily audit copy (S-117) belongs here too.** It needs the same settings, and replaces the manual steps in `infrastructure/audit-bucket-setup.md`. S-117 fixes its lock: compliance mode, 365 days.

## Split

Together about 800 changed lines, so four stories, one issue and one pull request each. The numbers are given when the issues are created.

| Step | Story | About | Points |
|---|---|---|---|
| 1 | **S-191:** this spec and the consumer | 300 lines | 3 |
| 2 | **Terraform that validates:** region, versions, lock file, state, `.gitignore`, a check without AWS | 200 lines | 2 |
| 3 | **From the device to the queue:** CA, device policy, rule, queues, roles | 250 lines | 2 |
| 4 | **The archive and audit buckets,** and the backend's right to write to them | 150 lines | 2 |

Step 1 does not depend on the others. Steps 2 to 4 follow each other.

## Files to create or change

**S-191:**

| File | Change |
|---|---|
| `backend/tankapi/consumer.py` | The consumer as above, with its start command |
| `backend/tankapi/records.py` | Numbers too large for the database are refused |
| `backend/tankapi/raw_archive.py`, `ingest.py` | The key for a refused message; in `ingest.py` only comments |
| `backend/tankapi/main.py` | No fallback to Sydney |
| `backend/requirements.txt`, `requirements-dev.txt`, `pyproject.toml` | `psycopg[binary]==3.3.9`, the version the tests use |
| `backend/env.example`, `backend/README.md` | The new settings, Mumbai |
| `backend/tests/test_consumer.py`, `test_records.py`, `test_raw_archive.py` | The tests below. Example values in tests and documents are made up throughout |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story |

**Steps 2 to 4:** `infrastructure/terraform/*.tf` and `tests/*.tftest.hcl`, `.terraform.lock.hcl`, `infrastructure/README.md`, `bootstrap-state.sh`, the two `.tfvars.example` files, `.gitignore`, and the status files. `state.tf` is removed: the bootstrap script makes that bucket. Step 4 also amends ADR-0007 (decision 3 below).

## Interfaces touched

None in `interfaces/`. No endpoint and no migration.

## Acceptance criteria

**S-191:**

1. With one bad message among ten, the other nine are stored and deleted. The bad one stays in the queue.
2. While the database is away, nothing is fetched. When it is back, everything is stored and no message has gone to the dead-letter queue.
3. A message is deleted only after it is archived and stored, or archived as refused. If the archive fails, it stays.
4. A refused message is in the archive under `refused/`, byte for byte.
5. A number outside 64 bits in any field is refused with a reason that names the field.
6. The consumer does not start without queue, region, database or archive, and says which one is missing. No region is fixed in the code.
7. The production requirements alone are enough to connect to PostgreSQL.
8. The backend component passes with at least 80 % coverage.

**Steps 2 to 4,** all without an AWS account:

9. `terraform fmt -check`, `terraform validate` and `terraform test` with a mocked provider pass.
10. The tests prove: a device may publish only on its own topic and may not subscribe; the rule's text, queue and error queue; only our role may send to the queue; the settings of the queues and buckets as above; the backend has no right to delete from or unlock a bucket.
11. What the rule's text produces is what the consumer reads (one shared example).
12. No key, certificate or account number is in the repository.

## Test plan

- **Automatic:** pytest with a mocked queue and bucket, on SQLite and PostgreSQL. Terraform's own tests with a mocked provider.
- **Not testable before the test environment exists:** the first connection of a device, the rule with real binary data, the rights between the real services, and the write-once lock. This is written down as the first thing to test there.
- **Bench:** not needed.

## Results of S-191

31 Dec 2026, on the development PC:

| Run | Result | Line coverage |
|---|---|---|
| Without PostgreSQL | 821 passed, 348 skipped | 96 % |
| The PostgreSQL tests | 346 passed | not counted by itself |

After these runs one duplicate helper, the consumer's own clock, was removed, and the consumer's tests were repeated on both databases. All passed.

In an environment with only the production requirements, the backend connected to the local PostgreSQL, and the consumer without settings stopped and named the missing ones.

## What only the tech lead can do, later

1. Decide gate 3 and create the AWS accounts.
2. **Make the CA** on an offline computer: key on an encrypted drive, an encrypted backup in another place, the written procedure (ADR-0005 decision 3). A separate CA for the test environment. A template for the procedure can come with step 3.
3. Run `bootstrap-state.sh` and the first `terraform apply`, and set the budget alert before that.
4. Sign the certificates of the devices.

## Cost of these parts

Calculated for Mumbai in US dollars a month, from AWS's price lists of October and December 2026, without tax: one message every 5 s per device, 30 days, at most 2.7 KB each (S-177). Up to three queue requests per message.

| | 5 devices | 100 devices |
|---|---|---|
| IoT Core: messages, connection, rule | 4 | 71 |
| Queue | 3 | 62 |
| **Archive: writing one object per message** | **13** | **259** |
| Archive: storage after one year | 2 | 42 |
| **Together** | **about 21** | **about 434** |

**The archive's write requests are the largest part, and ADR-0007's estimate does not contain them.** Ten messages in one object would cost 26 instead of 259 at 100 devices. That changes the archive key and the trim, so it is a story of its own (decision 4 below). The database, containers and logs are not included.

## Out of scope

- Containers, their scaling, Cognito and the database login: the next story. One consumer handles an estimated 10 messages a second, so 100 devices (20 a second) need several.
- Alarms, for example on the dead-letter queue, the dashboard's hosting, and any deployment.
- Reading data back from the archive, and a second copy of the archive in another region.
- MQTT over port 443.

## Open questions

All nine recommendations were approved by the tech lead on 31 Dec 2026.

1. **The split into four stories** in the order above? Recommended: yes.
2. **Should devices register themselves at their first connection?** Recommended: yes, as ADR-0007 says; no account step per device. The other way is to register each certificate by hand: a stolen CA key would then be useless, but every device costs an account step.
3. **Who writes the archive?** ADR-0007 decision 6 says IoT Core, S-124 built it in the backend. Recommended: only the backend, because the trim needs its key and a second copy would double the largest cost. Step 4 then amends ADR-0007.
4. **One object per message for now?** Recommended: yes, and a story to put about ten in one object before roughly 20 devices are connected (about 52 dollars a month then).
5. **How strong is the archive's lock?** Recommended for live: governance mode, 10 years. No role of ours can delete, but the account's owner still can, for example when a customer leaves and wants the data gone. Compliance mode would make that impossible for everyone. For test: 1 day.
6. **Two AWS accounts, one for test and one for live?** Recommended: yes. In one account the test rule and the live rule would both receive every message.
7. **May step 2 change `.github/workflows/terraform.yml`?** Recommended: yes. Today it can only fail, and it does so on every pull request that touches `infrastructure/`. If its actions were ever allowed, it would apply on every merge and print the account number in a public log. It would become a check only: format, validate, test, no AWS login, no blocked action.
8. **S3's own lock file instead of DynamoDB?** Recommended: yes, as decided on 26 Nov 2026.
9. **May Terraform be downloaded for the checks?** Terraform 1.17.3 (39 MB) and its AWS provider 6.75.0 (179 MB), from HashiCorp, checked against its checksums, in a temporary folder and not installed. Needed for steps 2 to 4 only. The files now ask for provider version 5; as nothing is deployed, moving to 6 costs nothing now.

## PR checklist notes

Branch `feature/S-191-aws-data-path`, title `feat(dashboard): make the queue consumer fit for real use (S-191)`, `Closes` the issue once it exists. No `safety` label. If S-190 is merged by then, `develop` is merged in first and its row in `docs/stories/README.md` becomes Done. No merge and no auto-merge by the agent.

## Sources

Read on 31 Dec 2026. AWS IoT Core Developer Guide: [first-connection registration](https://docs.aws.amazon.com/iot/latest/developerguide/jit-provisioning.html), [CA certificates](https://docs.aws.amazon.com/iot/latest/developerguide/manage-your-CA-certs.html), [binary payloads](https://docs.aws.amazon.com/iot/latest/developerguide/binary-payloads.html), [SQS action](https://docs.aws.amazon.com/iot/latest/developerguide/sqs-rule-action.html), [error action](https://docs.aws.amazon.com/iot/latest/developerguide/rule-error-handling.html), [certificate variables in policies](https://docs.aws.amazon.com/iot/latest/developerguide/cert-policy-variables.html), [conditions for roles](https://docs.aws.amazon.com/iot/latest/developerguide/cross-service-confused-deputy-prevention.html). [Dead-letter queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html), [queue encryption](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-configure-sqs-sse-queue.html), [S3 Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html). Terraform: [S3 state and its lock](https://developer.hashicorp.com/terraform/language/backend/s3), [CA resource](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iot_ca_certificate). Prices: AWS price lists for `ap-south-1` ([IoT Core](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSIoT/current/ap-south-1/index.json), [SQS](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSQueueService/current/ap-south-1/index.json), [S3](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/ap-south-1/index.json)).
