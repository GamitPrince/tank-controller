# S-200: The backend's network

- **Story ID:** S-200 (issue #423, first half of step 5 of [S-196](S-196-backend-on-aws.md)). Points: 2
- **Status:** covered by the tech lead's approval of S-196 on 31 Dec 2026. Built
- **Component:** `infrastructure/`. Title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed.

Step 5 grew to about 650 lines instead of 350, so the tech lead split it on 1 Jan 2027: this story, and S-201 for the safes, logs and roles. Neither needs the other.

## Goal

The Terraform files describe where the backend will run and who can reach it. Code only: nothing is applied, no AWS account is touched and nothing is paid for.

## Phase check

Phase 1, read-only for plant data. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **S-196:** private load balancer (decision 5), public addresses without a way in and no NAT gateway (decision 4), and an unencrypted connection between load balancer and web API (decision 6).
- **ADR-0007:** Mumbai.

## Design

| From | To | How |
|---|---|---|
| The internet | Nothing | No rule lets it in |
| Load balancer | Web API, port 8000 | The only way in. The load balancer checks `/health` |
| Web API, and the four other parts ("workers") | The internet | TCP on every port |
| Web API and workers | The two buckets | S3 gateway endpoint, inside AWS |
| Anybody | Load balancer | Nobody yet. The dashboard's hosting adds CloudFront |

- **Two kinds of subnets,** each in two zones. The load balancer's have no way to the internet, as CloudFront will need it. The containers' have one, but an address is public only if the container asks for it, which step 6 does.
- **Addresses:** `10.20.0.0/16` in test, `10.30.0.0/16` in live. A private way to Tiger Cloud needs ranges that do not overlap.
- **Only the load balancer and its listener cost by the hour.** Step 6 puts the switch into their `count`; nothing else has to change.

**Two things the plan does not name,** each can be changed later: the address ranges above, and **the way out on every port.** The database's port is known only to its safe. It can be narrowed once the private way to the database exists.

## Files to create or change

| File | Change |
|---|---|
| `infrastructure/terraform/network.tf` (new) | Network, load balancer, who reaches what |
| `infrastructure/terraform/tests/network.tftest.hcl` (new); the four others | Tests; made-up addresses for the load balancer, and its names |
| `infrastructure/README.md` | Who reaches the backend |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story; S-199 becomes Done |

No variables and no outputs: step 6 is in the same Terraform folder and uses the resources directly.

## Interfaces touched

None.

## Acceptance criteria

1. Nothing accepts a connection from the internet. The web API accepts the load balancer only, the other parts nobody.
2. The load balancer is private and checks `/health`, on the port that the image uses.
3. The containers reach the internet without a NAT gateway, and the two buckets inside AWS.
4. The load balancer and its listener can be switched off without changing anything else.
5. `infrastructure/check.sh` passes.

## Test plan

- **Automatic:** Terraform's own tests with a mocked AWS.
- **By hand:** each rule is broken on purpose once, in a copy, and a test has to fail.
- **Only with an account, so among the first tests there:** the containers reach the image, the queue, the archive, the login keys and the database; the load balancer finds the web API healthy; nothing answers from outside.
- **Bench:** not needed.

## Results

On 1 Jan 2027, on a Windows PC, with no AWS login and no `aws` command in reach:

- **`check.sh`:** passes, 28 tests, five of them new.
- **Broken on purpose:** 29 faults, one at a time in a copy, and each made a test fail. Among them: the web API open to the internet, a second way in written in three different forms, a public load balancer, a NAT gateway, and a changed port or health check in the backend.
- **Switched off:** with both `count` at 0 the rest still applies against the mocked AWS.

## Out of scope

Safes, logs and roles (S-201). Containers, daily jobs, the switch, CloudFront, a domain, the private way to the database, backend code and `.github/`. ADR-0007's amendment for the unencrypted connection is part of step 6.

## Open questions

None.

## PR checklist notes

Branch `feature/S-200-network`, title `feat(dashboard): add the backend's network (S-200)`, `Closes #423`. No `safety` label. S-198 and S-201 change the same status files; whichever is merged later takes `develop` in first. No merge and no auto-merge by the agent.

## Sources

Read on 1 Jan 2027.

- **Network:** [public addresses for Fargate](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html), [the free way to S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html) (needs DNS host names and resolution switched on), [Fargate's zones](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/AWS_Fargate-Regions.html) (no exception in Mumbai), [network of a Tiger Cloud service](https://www.tigerdata.com/docs/use-timescale/latest/security/vpc)
- **Load balancer:** [subnets in two zones](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html), [security groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-update-security-groups.html), [health checks](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html), [what CloudFront will need](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html) (private subnets, and an internet gateway in the network)
- **Terraform provider 6.75.0:** [load balancer](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/lb), [rules of a security group](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/vpc_security_group_ingress_rule), [security group](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/security_group) (Terraform removes AWS's "everything out" rule)
