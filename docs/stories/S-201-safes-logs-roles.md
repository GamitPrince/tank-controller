# S-201: Database safes, logs and roles

- **Story ID:** S-201 (issue #424, second half of step 5 of [S-196](S-196-backend-on-aws.md)). Points: 2
- **Status:** covered by the tech lead's approval of S-196 on 31 Dec 2026. Built
- **Component:** `infrastructure/`. Title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed.

Step 5 grew to about 650 lines instead of 350, so the tech lead split it on 1 Jan 2027: S-200 for the network, and this story. Neither needs the other.

## Goal

The Terraform files describe where the database passwords are kept, where each part of the backend logs, and what each part may do. Code only: nothing is applied, no AWS account is touched and nothing is paid for.

## Phase check

Phase 1, read-only for plant data. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-196:** two safes that Terraform never fills, one log per part, and the table of rights.
- **ADR-0007:** encrypted at rest.

## Design

### Safes

`tank-ai-database-app-<environment>` and `tank-ai-database-owner-<environment>`. Each holds five fields, and step 6 hands them to the containers:

| Field | `database-app` | `database-owner` | Setting in the container |
|---|---|---|---|
| `host`, `port`, `database` | the database | the same | `PGHOST`, `PGPORT`, `PGDATABASE` |
| `user` | `tankapi_app` | the owner of the tables | `PGUSER` |
| `password` | chosen by the tech lead | from Tiger Cloud | `PGPASSWORD` |

The database step takes these five from `database-owner`, and `TANKAPI_APP_PASSWORD` from the `password` in `database-app`.

### Rights

| Part | To start it (ECS "execution role") | The program itself (ECS "task role") |
|---|---|---|
| Web API | Open `database-app`, write its own log | None |
| Consumer | The same | Receive and delete in the ingest queue; add to `raw/` and `refused/` in the archive |
| Audit copy | The same | Add `audit-*` to the audit bucket |
| Trim | Open `database-owner`, write its own log | None |
| Database step | Open both, write its own log | None |

- **A part without rights gets no role,** so there is nothing to misuse. That makes seven roles in place of the one of S-116.
- **Checked against the code:** `consumer.py` calls `receive_message`, `delete_message` and `put_object`; `audit_copy.py` calls `put_object`, also in the version of S-198; `trim.py`, `migrate.py` and the web API call nothing in AWS that needs a right. The old role could also read the queue's settings and change a message's waiting time; no code does.
- The image is public, so no role needs a right to fetch it.

**Logs:** `/ecs/tank-ai-<part>-<environment>`, 14 days in test and 90 in live.

**Two things the plan does not name,** each can be changed later:

1. **Only ECS in our own account may use the roles.** AWS recommends this for the program's role and does not mention it for the one that starts the container. If AWS refuses it there, no container starts, which the first test shows at once.
2. **A deleted safe keeps its name for 30 days,** AWS's default, and can be brought back in that time.

## Files to create or change

| File | Change |
|---|---|
| `infrastructure/terraform/secrets.tf`, `logs.tf` (new) | Two safes, five logs |
| `infrastructure/terraform/iam.tf` | Seven roles instead of one |
| `infrastructure/terraform/outputs.tf`, `sqs.tf` | The names of the safes; the old role goes; a comment |
| `infrastructure/terraform/tests/parts.tftest.hcl` (new); `buckets`, `device_path`, `environment` | Tests. The checks of the old role move to `parts` |
| `infrastructure/README.md` | How to fill the safes |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story; S-199 becomes Done |

`variables.tf` needs no change. Step 6 is in the same Terraform folder and uses the resources directly, so there are no outputs for it.

## Interfaces touched

None.

## Acceptance criteria

1. Each part has the rights of the table above and no other. No other role or policy exists unnoticed.
2. No value of a safe is in the files, and Terraform neither makes nor reads one. So none can be in the plan or the state.
3. One log per part, 14 days in test and 90 in live.
4. `infrastructure/check.sh` passes.

## Test plan

- **Automatic:** Terraform's own tests with a mocked AWS.
- **By hand:** each rule is broken on purpose once, in a copy, and a test has to fail.
- **Only with an account, so among the first tests there:** the containers start with these roles, get the values of the safes, write their logs, and reach the queue and the buckets.
- **Bench:** not needed.

## Results

On 1 Jan 2027, on a Windows PC, with no AWS login and no `aws` command in reach:

- **`check.sh`:** passes, 29 tests, six of them new. Together with S-200 it passes with 34.
- **Broken on purpose:** 29 faults, one at a time in a copy, and each made a test fail. Among them: a value written into or read from a safe, the owner's safe for the web API, more or fewer rights for the consumer and the audit copy, and an added administrator policy.

## Out of scope

The network (S-200). Containers, daily jobs and their scheduler's role, backend code and `.github/`.

## Open questions

None.

## PR checklist notes

Branch `feature/S-201-safes-logs-roles`, title `feat(dashboard): add the database safes, logs and exact roles (S-201)`, `Closes #424`. No `safety` label. S-198 and S-200 change the same status files; whichever is merged later takes `develop` in first. No merge and no auto-merge by the agent.

## Sources

Read on 1 Jan 2027.

- **Roles:** [execution role](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_execution_IAM_role.html), [task role](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-iam-roles.html)
- **Safes:** [fields as settings](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/secrets-envvar-secrets-manager.html), [encryption](https://docs.aws.amazon.com/secretsmanager/latest/userguide/security-encryption.html)
- **Terraform provider 6.75.0:** [safe](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/secretsmanager_secret)
