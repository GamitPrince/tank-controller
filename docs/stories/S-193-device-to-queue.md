# S-193: From the device to the queue

- **Story ID:** S-193 (issue #411). Points: 2.
- **Status:** approved by the tech lead on 31 Dec 2026. Built
- **Component:** `infrastructure/`, with one test in `backend/`. Title scope `dashboard`, as in S-192
- **Review flags:** one approval from a collaborator other than the author. It sets which devices may connect and what they may send. Not a safety path; `interfaces/` and `.github/` are not changed.

## Goal

The Terraform files describe the whole way of a message from the device to the ingest queue: our own CA, the registration of a device at its first connection, what a device may do, the topic rule and the queues. This is step 3 of the AWS data path ([S-191](S-191-aws-data-path.md)).

Nothing is applied, no AWS account is touched and nothing is paid for.

## Phase check

Phase 1, read-only for plant data. A device may connect and publish its own records, and nothing else. It cannot subscribe or receive, so nobody can send it a message or a command. Nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **ADR-0005:** our own CA with its key offline. The certificate names the device ID. A device publishes only on its own topic. A blocked device is deactivated at the broker.
- **S-191, approved 31 Dec 2026:** devices register themselves at their first connection. The rule's text, the queues' settings, and only the rule may send to the ingest queue.

## Design

| Part | What it does |
|---|---|
| **CA** | Registered in the mode that needs no proof with the CA key. The certificate comes from the settings file, which Git ignores. Terraform refuses a text that contains a private key |
| **First connection** | AWS checks the CA's signature, makes an entry with the device ID as its name, attaches the policy and activates the certificate. A device with a renewed certificate keeps its entry |
| **Device policy** | One for all. The device ID comes from the certificate: connect under this ID, publish on `tank/<this ID>/records` |
| **Topic rule** | Turns the message into JSON with the topic and the payload in base64, and sends it to the ingest queue |
| **Queue for rule errors** (new) | What the rule cannot deliver, with the reason. Kept 14 days |
| **Ingest queue** | 5 tries instead of 3, 7 days instead of 4, encryption written down |
| **Roles** | The rule's role may only send to those two queues. A second role registers devices. Each can be used only by IoT Core of our account, and only for this rule or this registration |

**The order matters.** IoT Core confirms a message even when no rule takes it, and the device then forgets it. So the CA is registered last, when the way to the queue is complete.

**Two details differ from S-191:**

- **The queues get no access list of their own.** Today's list lets IoT Core of any AWS account send. Without a list, only identities of our own account with an explicit right can use a queue, and in these files only the rule's role may send. A stricter list would also stop the tech lead from moving messages back from the dead-letter queue.
- **The rule's name ends with the environment,** `tank_records_to_sqs_test`, like all other names.

**One shared example** connects the two sides: `backend/tests/fixtures/topic-rule-message.json` holds the rule's text and a message as the rule writes it. Terraform's test compares the text with the rule. The backend's test gives the message to the consumer, and checks that the same text is in the Terraform file. So neither side can change alone.

## Files to create or change

| File | Change |
|---|---|
| `infrastructure/terraform/iot.tf` (new) | CA, first connection, device policy, rule |
| `infrastructure/terraform/iam.tf`, `sqs.tf`, `variables.tf`, `outputs.tf` | The roles, the queues, the CA certificate as a setting |
| `infrastructure/terraform/tests/device_path.tftest.hcl` (new), `environment.tftest.hcl` | The tests below |
| `infrastructure/README.md`, the two `.tfvars.example` files | The new setting, blocking a device, the queue for rule errors |
| `backend/tests/fixtures/topic-rule-message.json` (new), `backend/tests/test_consumer.py` | The shared example |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story; S-192 becomes Done |

About 400 added lines without the documents, 190 of them Terraform and 180 tests, over the 300 we aim for.

## Interfaces touched

None.

## Acceptance criteria

1. The policy holds exactly two rights: connect under the own ID and publish on the own topic.
2. A device of our CA gets its own name, the policy and an active certificate. The CA is registered only after the rule and its rights exist.
3. The rule's text, its queue and its error queue are as above, and the consumer reads the shared example.
4. The rule's role may send to its two queues only, and the backend's role may not send. No queue has an access list.
5. The queues have the settings of the table in S-191.
6. A private key in the settings is refused.
7. `infrastructure/check.sh` and the backend component pass, on a PC and in the pull request.

## Test plan

- **Automatic:** Terraform's own tests with a mocked AWS, and pytest.
- **By hand:** each rule is broken on purpose once, and the check has to fail. Result written here.
- **Already tried:** a draft passes format, validate and ten tests in a temporary folder.
- **Not testable without an account,** and so the first things to test there: the first connection, a renewed certificate, a device on a strange topic, the rule with real binary data, the error queue.
- **Bench:** not needed.

## Out of scope

- **The written procedure for making the CA** (ADR-0005 decision 3). It also has to settle how long the CA is valid and where its key and backup are kept, so it is a small story of its own. It is needed before the first `apply`, not before. Written in [S-195](S-195-own-ca-procedure.md).
- The archive and audit buckets: step 4.
- An alarm when something lies in the queue for rule errors or the dead-letter queue, and a way to feed those messages back in.

## Open questions

None.

## Results

On 31 Dec 2026, on a Windows PC, without an AWS login:

- **`check.sh`:** passes, 10 tests.
- **Broken on purpose:** 16 faults, one at a time in a copy, and each made a test fail. Device: any client ID, any topic, a right to subscribe, another name, an inactive certificate, no self-registration. Rule: raw payload, wrong queue, switched off. Roles: each opened to more callers, the rule's role with all rights on the queues. Queues: 3 tries, 4 days, no encryption. Settings: a private key accepted.
- **Order:** no test can see it. Terraform's own graph shows that the CA depends on the rule, the rule on its role's rights, and those on the queues.
- **Backend:** 828 passed, 358 skipped, 96.9 % line coverage. The new test also passes on PostgreSQL.

## PR checklist notes

Branch `feature/S-193-device-to-queue`, title `feat(dashboard): add the way from the device to the queue (S-193)`, `Closes` the issue once it exists. No `safety` label. No merge and no auto-merge by the agent.

## Sources

Read on 31 Dec 2026. AWS IoT Core Developer Guide: [first connection](https://docs.aws.amazon.com/iot/latest/developerguide/jit-provisioning.html), [templates](https://docs.aws.amazon.com/iot/latest/developerguide/provision-template.html), [CA certificates](https://docs.aws.amazon.com/iot/latest/developerguide/manage-your-CA-certs.html), [certificate variables in policies](https://docs.aws.amazon.com/iot/latest/developerguide/cert-policy-variables.html), [binary payloads](https://docs.aws.amazon.com/iot/latest/developerguide/binary-payloads.html), [SQS action](https://docs.aws.amazon.com/iot/latest/developerguide/sqs-rule-action.html), [error action](https://docs.aws.amazon.com/iot/latest/developerguide/rule-error-handling.html), [conditions for roles](https://docs.aws.amazon.com/iot/latest/developerguide/cross-service-confused-deputy-prevention.html). [The managed policy for the registration](https://docs.aws.amazon.com/aws-managed-policy/latest/reference/AWSIoTThingsRegistration.html).
