# S-116: Terraform blueprints for Tank-AI cloud infrastructure

**Story:** S-116  
**GitHub issue:** #237  
**Goal:** Define reusable Terraform infrastructure as code for Tank-AI cloud (test and production), following ADR-0007 and ADR-0009 decisions: managed AWS services, two separate state copies, S3 remote state with encryption/versioning/lock file, OIDC roles (no permanent keys), and GitHub-owned actions only.  
**Phase:** Phase 1 ✓  
**Component(s):** Infrastructure, CI/CD  

---

## Review flags

- EE approval: N/A (infrastructure, not hardware/safety)
- One non-author collaborator: Yes, required

---

## Decisions already made

From **ADR-0007** (Cloud): [0007-cloud.md](../adr/0007-cloud.md)
- Managed AWS services (IoT Core, SQS, TimescaleDB)
- Terraform or OpenTofu for blueprints
- Two separate state copies (test, live)
- S3 remote state with encryption, versioning, lock file (DynamoDB)
- No paid services until three gates pass

From **ADR-0009** (CI and deployment): [0009-ci.md](../adr/0009-ci.md)
- GitHub-owned actions only
- OIDC roles for AWS login (no permanent keys)
- Merge to `develop` → test, tag on `main` → production
- Approval required for production apply

From **S-114** (IoT Core and SQS): [S-114-iot-core-rule-sqs.md](S-114-iot-core-rule-sqs.md)
- SQS queues: `tank-ai-ingest` (main), `tank-ai-ingest-dlq` (dead-letter)
- IoT Core rule publishes device records to SQS

---

## Files to create or change

**New:**
- `infrastructure/terraform/main.tf` — provider config, remote state backend
- `infrastructure/terraform/variables.tf` — inputs (environment, region, state bucket, lock table)
- `infrastructure/terraform/state.tf` — S3 state bucket (versioning, encryption) + DynamoDB lock table
- `infrastructure/terraform/iam.tf` — IAM roles: IoT → SQS service role, backend ECS role (future)
- `infrastructure/terraform/sqs.tf` — SQS queues and dead-letter queue
- `infrastructure/terraform/outputs.tf` — queue URLs, role ARNs
- `infrastructure/terraform/.terraform.lock.hcl` — dependency lock (commit)
- `infrastructure/terraform-test.tfvars.example` — test environment template (never commit real .tfvars)
- `infrastructure/terraform-prod.tfvars.example` — production environment template
- `infrastructure/bootstrap-state.sh` — manual or scripted setup for S3 state bucket and DynamoDB lock
- `infrastructure/README.md` — bootstrap and usage documentation
- `.github/workflows/terraform.yml` — new GitHub Actions workflow (do NOT edit existing workflows)

**Modify:**
- None (workflow is new, do not edit existing `.github/workflows/` files)

---

## Interfaces touched

- AWS S3 (remote state storage)
- AWS DynamoDB (Terraform lock file)
- AWS SQS (ingest queue and DLQ)
- AWS IAM (roles for IoT Core and ECS)
- GitHub Actions (Terraform plan/apply workflow)

---

## Acceptance criteria

1. ✓ `terraform validate` passes (all .tf files are syntactically valid)
2. ✓ `terraform fmt -check` passes (all files are formatted)
3. ✓ Test and production states are separate (different `.tfvars`)
4. ✓ No hardcoded secrets, region, or account ID in code (all via variables)
5. ✓ All AWS resources are tagged with Environment, Project, and Cost Center
6. ✓ `.terraform.lock.hcl` is committed (reproducible builds)
7. ✓ Bootstrap script or documentation exists for first-time state setup
8. ✓ `.github/workflows/terraform.yml` runs plan on PR, apply on merge to develop (test) and tagged release on main (production)
9. ✓ Workflow uses GitHub-owned actions only (`actions/checkout@v4`, `hashicorp/setup-terraform@v2`, `aws-actions/configure-aws-credentials@v4`)
10. ✓ `.tfvars` files are in `.gitignore` (never commit secrets or environment-specific values)

---

## Test plan

- [ ] **Local validation:** Run `terraform validate` and `terraform fmt -check` on the new files
- [ ] **Workflow syntax:** Merge to develop and confirm `.github/workflows/terraform.yml` runs without errors (plan step)
- [ ] **No hard-coded values:** Verify all variables come from `.tfvars` or environment, not literals
- [ ] **Lock file:** Confirm `.terraform.lock.hcl` is committed and reproducible

---

## Out of scope

- ECS/EKS deployment (backend container scheduling)
- MQTT broker setup (IoT Core is managed by AWS)
- Customer-specific resources (tenants, plants, tanks)
- Real cloud deployment (test only; production requires three ADR-0007 gates)
- Cognito user pool (separate story)
- RDS/TimescaleDB provisioning (covered in S-100)

---

## Open questions

**[Confirm]**  
1. Should the backend ECS task role be pre-defined in this story, or deferred to the ECS/deployment story? → *Pre-define but do not use; leave the task definition to a later story.*
2. AWS region is `ap-southeast-2` (confirmed in background). Confirm: use the same region for both test and production? → *Yes, same region, different AWS account or prefix.*
3. Lock table name and S3 bucket prefix: use `tank-ai-terraform-{test,prod}`? → *Yes, `tank-ai-terraform-state-{environment}` for bucket, `tank-ai-lock-{environment}` for table.*

---

## PR checklist notes

- [ ] Title: `feat(dashboard): Terraform blueprints for Tank-AI cloud (S-116)`
- [ ] `Closes #237`
- [ ] All 7 checklist items `[x]` (EE approval and bench test n/a: check "not applicable")
- [ ] No secrets, .tfvars, or AWS keys committed
- [ ] `terraform validate` passes in CI
- [ ] No third-party Actions; GitHub-owned only
- [ ] `.terraform.lock.hcl` committed
