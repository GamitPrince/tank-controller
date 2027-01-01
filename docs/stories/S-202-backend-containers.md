# S-202: The backend's containers

- **Story ID:** S-202 (issue #429, first half of step 6 of [S-196](S-196-backend-on-aws.md)). Points: 2
- **Status:** covered by the tech lead's approval of S-196 on 31 Dec 2026. Built
- **Component:** `infrastructure/`. Title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/`, `.github/` and the backend's code are not changed

Step 6 grew to about 870 lines instead of 350, so the tech lead split it on 1 Jan 2027: this story, and S-205 for the services, the daily jobs and the switch. S-205 needs this one.

## Goal

The Terraform files describe the five containers of the backend: what each one starts, its settings, its roles and its database login. Code only: nothing is applied, no AWS account is touched and nothing is paid for.

## Phase check

Phase 1, read-only for plant data. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-196:** ECS with Fargate (decision 2), the image on GitHub named by its checksum (7), the sizes and the database logins.
- **S-201:** the safes, logs and roles of each part.

## Design

All five use the same image with 0.25 processor and 0.5 GB, and run as the user `appuser`.

| Part | Settings | Database login from |
|---|---|---|
| Web API | Empty database address, issuer, keys' address and app client of the user pool | `database-app` |
| Consumer | Empty database address, queue, region, archive bucket | `database-app` |
| Audit copy | Empty database address, audit bucket, region | `database-app` |
| Trim | Empty database address, under the trim's own name | `database-owner` |
| Database step | None | `database-owner`, and the password from `database-app` |

- **A test reads the backend's Python files** and compares the names in them with this table, so a new setting in the code cannot be forgotten. Seven names are left out on purpose: each has a default or is for a developer's PC.
- The list of certificates and `verify-full` are set in the image (S-197), so no part sets them again.
- **Old versions of a container's description are kept,** free of charge. AWS can only go back to one that still exists.
- **Terraform prints the command for the database step,** with the right network. Only the tech lead runs it.

## Files to create or change

| File | Change |
|---|---|
| `infrastructure/terraform/containers.tf` (new) | The cluster and the five containers |
| `infrastructure/terraform/variables.tf`, `outputs.tf` | The image; the command for the database step |
| `infrastructure/terraform/tests/containers.tftest.hcl` (new); the six others | Tests; the new setting |
| Both `.tfvars.example` files, `infrastructure/README.md` | The image, the first start, the database step |
| `docs/adr/ADR-0007-cloud-architecture.md` | Amendment: Fargate, the database login, the one unencrypted connection, the cost |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md`, `S-196-backend-on-aws.md` | This story; S-198 and S-201 become Done |

## Interfaces touched

None.

## Acceptance criteria

1. Each part gets exactly the settings its code asks for, its own roles and log, and its own database login.
2. No password is in the files, and none can be in the plan, the state or a container's description (S-196, criterion 7).
3. The image is named by its checksum; a tag is refused. No container runs as root.
4. `infrastructure/check.sh` passes (S-196, criterion 13).

## Test plan

- **Automatic:** Terraform's own tests with a mocked AWS.
- **By hand:** each rule is broken on purpose once, in a copy, and a test has to fail.
- **Only with an account, so among the first tests there:** the containers start, get the values of the safes, and have enough memory with 0.5 GB; the database step runs from inside the image.
- **Bench:** not needed.

## Results

On 1 Jan 2027, on a Windows PC, with no AWS login and no `aws` command in reach:

- **`check.sh`:** passes, 40 tests, six of them new.
- **Broken on purpose:** 25 faults, one at a time in a copy, and each made a test fail. Among them: a password among the settings, the wrong safe, an image with a tag, a container that runs as root, and a new setting in the backend's code.

**A limit of these tests:** CI checks the Terraform files only when `infrastructure/` changes. So a new setting in the backend alone is found with the next change here, not in the backend's own pull request. Changing that needs `.github/workflows/ci.yml`, which is not part of this story.

## Out of scope

The services, the daily jobs, the switch and updates (S-205). CloudFront, a domain, the dashboard, alarms, the private way to the database, backend code and `.github/`.

## Open questions

None.

## PR checklist notes

Branch `feature/S-202-containers`, title `feat(dashboard): describe the backend's containers (S-202)`, `Closes #429`. No `safety` label. No merge and no auto-merge by the agent.

## Sources

Read on 1 Jan 2027.

- **Containers:** [settings of a task](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html) (image by checksum), [fields of a safe as settings](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/secrets-envvar-secrets-manager.html), [old versions of a task](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-definition-state.html) (a removed one cannot start new containers)
- **Terraform provider 6.75.0:** [task definition](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/ecs_task_definition)
