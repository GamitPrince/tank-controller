# S-205: The services and the daily jobs

- **Story ID:** S-205 (issue #430, second half of step 6, the last one, of [S-196](S-196-backend-on-aws.md)). Points: 2
- **Status:** covered by the tech lead's approval of S-196 on 31 Dec 2026. Built
- **Component:** `infrastructure/`. Title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/`, `.github/` and the backend's code are not changed

Step 6 grew to about 870 lines instead of 350, so the tech lead split it on 1 Jan 2027: [S-202](S-202-backend-containers.md) for the containers, and this story, which needs it.

## Goal

The Terraform files describe what runs and when: the web API and the consumer, the daily jobs, and one switch that turns everything off that costs by the hour. Code only: nothing is applied, no AWS account is touched and nothing is paid for.

## Phase check

Phase 1, read-only for plant data. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-196:** ECS with Fargate (decision 2), one consumer (3), public addresses without a way in (4), the times of the daily jobs, and the switch.
- **S-198:** at most 4 web containers and 2 consumers at once, because of the database's connection limit.

## Design

### What runs

| Part | Runs |
|---|---|
| Web API | 1 in test, 2 in live, behind the private load balancer |
| Consumer | 1 |
| Audit copy | Daily, 02:00 UTC |
| Trim | Daily, 03:00 UTC |
| Database step | Only when a person starts it (S-202) |

No container can be entered from outside. The scheduler has a role of its own, which may start the two daily jobs and hand over their roles, and nothing else.

### Replacing a version

| | Web API | Consumer |
|---|---|---|
| Order | New ones first, then the old ones stop | The old one stops first, then the new one starts |
| Running at once | At most 4 in live, 2 in test | One |
| Away meanwhile | No | A minute or two. The messages wait in the queue |

- **A new version that does not start:** after a few tries AWS goes back to the old one, and `terraform apply` ends with an error. Old versions are kept for this. After a migration, and at the very first start, AWS does not go back.
- **AWS waits 30 s before it stops an old web container,** not 5 minutes as by default, because it holds its database connections meanwhile.

### The switch and the pause

| Setting | Removed or stopped | For |
|---|---|---|
| `switched_on = false`, the default | Containers, load balancer, schedules | An idle test environment, and the first start |
| `paused = true` | Web API and consumer go to 0, the daily jobs wait. The load balancer stays | An update with a migration |

**The first start in a new account** is the same switch: off, fill the safes, run the database step, on. The steps are in `infrastructure/README.md`.

### What the plan does not name

Each can be changed later:

1. **The setting `paused`.** The plan says "consumer and web API to 0". Done by hand in AWS, the next `terraform apply` would start them again before the database step has run.
2. **The consumer's order.** S-198 allows two at once during an update. One at a time is safer: two can lose alarms (S-196, decision 3).
3. **A failed start of a daily job is repeated for up to a day,** AWS's default.

## Files to create or change

| File | Change |
|---|---|
| `infrastructure/terraform/containers.tf` | The two services |
| `infrastructure/terraform/jobs.tf` (new) | The schedules and their role |
| `infrastructure/terraform/network.tf`, `variables.tf` | The switch and the pause; 30 s for an old web container |
| `infrastructure/terraform/tests/services.tftest.hcl` (new); `network`, `environment`, `parts` | Tests; the new role in `parts` |
| Both `.tfvars.example` files, `infrastructure/README.md` | The switch; first start, new version, migration |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md`, `S-196-backend-on-aws.md` | This story; all six steps of S-196 are built |

## Interfaces touched

None.

## Acceptance criteria

1. At most 4 web containers and 2 consumers run at once (S-196, criterion 9).
2. The scheduler may start the two daily jobs only. No container accepts a connection from the internet (S-196, criterion 11).
3. `switched_on = false` leaves no container, load balancer, public address or schedule, and removes nothing else (S-196, criterion 12).
4. `infrastructure/check.sh` passes (S-196, criterion 13).

## Test plan

- **Automatic:** Terraform's own tests with a mocked AWS.
- **By hand:** each rule is broken on purpose once, in a copy, and a test has to fail.
- **Only with an account, so among the first tests there:** the containers stay up; the web API is healthy behind the load balancer; the daily jobs start on time; an update, one that fails, and one with a migration; switching off and on; how fast one consumer is.
- **Bench:** not needed.

## Results

On 1 Jan 2027, on a Windows PC, with no AWS login and no `aws` command in reach:

- **`check.sh`:** passes, 47 tests, seven of them new.
- **Broken on purpose:** 26 faults, one at a time in a copy, and each made a test fail. Among them: two consumers during an update, a container that can be entered, the right to start any container, and each part of the switch left on.
- **The switch against the mocked AWS:** on, paused, off and on again. The network and the queue stay the same ones.

## Out of scope

More than one consumer, CloudFront, a domain, the dashboard, alarms, automatic deployment, the private way to the database, backend code and `.github/`.

## Open questions

None.

## PR checklist notes

Branch `feature/S-205-services-and-jobs`, title `feat(dashboard): add the services and the daily jobs (S-205)`, `Closes #430`. S-202 is merged first; then this branch takes `develop` in. No `safety` label. No merge and no auto-merge by the agent.

## Sources

Read on 1 Jan 2027.

- **Replacing:** [30 s to stop](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html), [how many run at once](https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_DeploymentConfiguration.html), [going back to the old version](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-circuit-breaker.html), [balance between zones](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-rebalancing.html) (not possible at 100 %), [stopping behind a load balancer](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/load-balancer-connection-draining.html), [life of a container](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-lifecycle-explanation.html)
- **Daily jobs:** [starting a container](https://docs.aws.amazon.com/scheduler/latest/UserGuide/managing-targets-templated.html), [the right to start and to hand over roles](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/CWE_IAM_role.html), [only our own schedules](https://docs.aws.amazon.com/scheduler/latest/UserGuide/cross-service-confused-deputy-prevention.html)
- **Terraform provider 6.75.0:** [service](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/ecs_service), [schedule](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/scheduler_schedule), and [its code](https://github.com/hashicorp/terraform-provider-aws/blob/v6.75.0/internal/service/ecs/service.go) for the error after AWS went back
