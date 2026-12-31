# S-192: Terraform files that validate

- **Story ID:** S-192 (issue #409). Points: 2.
- **Status:** approved by the tech lead on 31 Dec 2026, with a check that blocks the merge. Built
- **Component:** `infrastructure/`. Title scope `dashboard`, as in S-191 (there is none for infrastructure)
- **Review flags:** one approval from a collaborator other than the author. `.github/workflows/ci.yml` gets a job and `terraform.yml` is deleted. Not a safety path; `interfaces/` is not changed.

## Goal

The Terraform files pass Terraform's own checks, on a PC and on every pull request that changes them, without an AWS account. This is step 2 of the AWS data path ([S-191](S-191-aws-data-path.md)). Steps 3 and 4 build on it.

Nothing is applied, no AWS account is touched and nothing is paid for.

## Phase check

Phase 1. Only cloud blueprints and their check change. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **ADR-0009, amendment 3:** Terraform in `infrastructure/terraform/`, state in S3 with S3's own lock file, test and live apart, state never committed.
- **ADR-0007:** production in Mumbai. Gate 3 is open, so nothing is deployed.
- **S-191, approved 31 Dec 2026:** one AWS account each for test and live, S3's lock instead of DynamoDB, `terraform.yml` may become a check only (now a job in `ci.yml`, see the end), and Terraform 1.17.3 with AWS provider 6.75.0 may be downloaded to a temporary folder.

## What was checked

31 Dec 2026, in a temporary folder on the development PC, with Terraform 1.17.3 and provider 6.75.0:

- **Today's files fail.** Validate reports four errors, three in the CA and one in the DynamoDB lock table, and one file is not formatted.
- **A draft of the changes below passes** format, validate and four tests, in about 5 seconds and without an AWS login.
- The provider is a 179 MB download and takes 0.8 GB on disk.

## Design

| Part | Change |
|---|---|
| Region | No default. Mumbai in both `.tfvars.example` files and in the bootstrap script |
| Versions | Terraform 1.11 or newer, the first with a finished S3 lock. AWS provider 6. `.terraform.lock.hcl` is committed and fixes the exact provider and its checksums, for Windows and Linux |
| State | The lock file and encryption are switched on in `main.tf`, so nobody can forget them. `state.tf` goes: it managed the bucket that holds its own state |
| Bootstrap script | No DynamoDB table. It gets the one rule from `state.tf` that it lacked: old versions of the state are deleted after 90 days. It stops if the login or the bucket belongs to another account; before, it hid every error at that point |
| **The right account** | New: Terraform refuses to run when the login belongs to another account than the one in the settings. This matters because test and live get an account each |
| CA | Removed until step 3. It uses a wrong argument, lacks a required one and reads a file that does not exist |
| The rule's role | The condition that AWS does not document is replaced by the documented one: only IoT Core of our own account |
| `.gitignore` | `*.tfstate*`, `tfplan` and `*.tfplan`. Today only `.terraform.tfstate*` is ignored, a name that Terraform does not use |

The queues keep their settings; the new ones, and who may send to them, come in step 3.

### The check

`infrastructure/check.sh` runs format, `init -backend=false`, validate and test. It is the same script on a PC and on GitHub.

The new job `infrastructure` in `ci.yml` downloads Terraform 1.17.3 from HashiCorp, compares it with the checksum written in the file, and runs the script. `ci-gate` waits for it, so a failure blocks the merge. No AWS login, plan, apply or output, only `actions/checkout`, and only the right to read the repository. `terraform.yml` is deleted.

## Files to create or change

| File | Change |
|---|---|
| `infrastructure/terraform/main.tf`, `variables.tf`, `outputs.tf`, `iam.tf` | As above |
| `infrastructure/terraform/sqs.tf` | Format only |
| `infrastructure/terraform/state.tf` | Deleted |
| `infrastructure/terraform/.terraform.lock.hcl` (new) | Written by Terraform |
| `infrastructure/terraform/tests/environment.tftest.hcl` (new) | The tests below |
| `infrastructure/check.sh` (new) | The check |
| `infrastructure/bootstrap-state.sh`, `README.md`, the two `.tfvars.example` files | As above. The README also names ADR files that do not exist and says that a merge deploys |
| `.gitignore`, `.github/workflows/ci.yml` | As above |
| `.github/workflows/terraform.yml` | Deleted |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story; S-191 becomes Done |

## Interfaces touched

None.

## Acceptance criteria

1. `terraform fmt -check`, `init -backend=false`, `validate` and `test` pass on a PC and in the pull request, without an AWS login.
2. The tests prove: the names carry the environment; only IoT Core of our own account may use the rule's role; an unknown environment and a wrong account number are refused.
3. A wrong file fails the check.
4. The bootstrap script, run against a stand-in for the `aws` command, makes no DynamoDB table and stops when the login or the bucket belongs to another account.
5. No region is fixed in the `.tf` files. No key, certificate or real account number is in the repository, and the workflow prints none.
6. State and plan files are ignored by Git; `.terraform.lock.hcl` is not.

## Test plan

- **Automatic:** `infrastructure/check.sh`, on a PC and in the pull request. AWS is mocked by Terraform itself.
- **By hand:** criteria 3 and 4, with the result written here.
- **Not testable without an account:** the bootstrap script and the state lock for real, and the refusal of a wrong account.
- **Bench:** not needed.

## Results

31 Dec 2026, on the development PC (Windows). Linux is checked by the pull request.

- **`check.sh`** passes with four tests, in 14 seconds once the provider is there, with no AWS login within reach.
- **Eight faults made on purpose,** one at a time, each failed the check: a wrong format, a wrong argument, provider 5, the rule's role without its condition, a name without the environment, a short account number, an unknown environment, and no Terraform at all.
- **The bootstrap script** against a stand-in for `aws`: a new bucket and a second run work, without DynamoDB. It stops at another account's login before changing anything, at somebody else's bucket, and at an unknown environment.
- **The first run in CI failed:** the lock file had been made on Windows and lacked one checksum that Terraform needs on Linux. `terraform providers lock` added it, and `infrastructure/README.md` now says how.

## Out of scope

- CA, device policy, rule, error queue and the queues' settings: step 3. Buckets: step 4, which also replaces `infrastructure/audit-bucket-setup.md` with its Sydney region.
- A deployment by GitHub (ADR-0009): after gate 3, as a story of its own.

## Open questions

1. **Should a failed Terraform check block the merge?** With `terraform.yml` it only shows red, because the ruleset requires `ci-gate`, `pr-policy` and `interfaces-review` alone. Recommended: yes, so the check becomes a job in `ci.yml`, about 15 lines, `ci-gate` waits for it like for the other components, and `terraform.yml` is deleted. **Answered on 31 Dec 2026: yes.**

## PR checklist notes

Branch `feature/S-192-terraform-validates`, title `feat(dashboard): make the Terraform files validate (S-192)`, `Closes` the issue once it exists. No `safety` label. No merge and no auto-merge by the agent.

## Sources

Read on 31 Dec 2026: [S3 state and its lock](https://developer.hashicorp.com/terraform/language/backend/s3), [the provider's lock file](https://developer.hashicorp.com/terraform/language/files/dependency-lock), [conditions for roles used by IoT Core](https://docs.aws.amazon.com/iot/latest/developerguide/cross-service-confused-deputy-prevention.html).
