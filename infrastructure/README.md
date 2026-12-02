# Tank-AI Infrastructure

This directory contains Terraform infrastructure as code (IaC) for Tank-AI cloud deployment on AWS, following ADR-0007 and ADR-0009 decisions.

## Architecture

- **Provider:** AWS (ap-southeast-2)
- **Remote state:** S3 bucket with versioning and encryption
- **State lock:** DynamoDB table
- **Environments:** `test` and `prod` (separate state files)
- **Resources:**
  - SQS queues (ingest, dead-letter)
  - IAM roles (IoT Core, ECS backend)
  - S3 and DynamoDB for state management

## Prerequisites

1. AWS CLI configured with credentials and default region
2. Terraform >= 1.0
3. Appropriate IAM permissions to create S3, DynamoDB, SQS, and IAM resources

## Bootstrap (One-time setup)

Before the first `terraform apply`, bootstrap the remote state infrastructure:

```bash
chmod +x bootstrap-state.sh
./bootstrap-state.sh test 123456789012      # test environment
./bootstrap-state.sh prod 987654321098      # production environment
```

This script:
- Creates S3 buckets for state storage
- Enables versioning and encryption on S3
- Creates DynamoDB lock tables
- Blocks public access to S3 buckets

## Setup

### 1. Create `.tfvars` files from templates

```bash
cp terraform-test.tfvars.example terraform-test.tfvars
cp terraform-prod.tfvars.example terraform-prod.tfvars
```

Edit each file with your AWS account IDs and settings.

**NEVER commit `.tfvars` files to Git.** They are ignored by `.gitignore`.

### 2. Initialize Terraform

```bash
cd terraform
terraform init \
  -backend-config="bucket=tank-ai-terraform-state-test-123456789012" \
  -backend-config="key=terraform-test.tfstate" \
  -backend-config="region=ap-southeast-2" \
  -backend-config="dynamodb_table=tank-ai-lock-test"
```

Replace values with your actual S3 bucket name, key, and lock table.

### 3. Validate configuration

```bash
terraform validate
terraform fmt -check
```

### 4. Plan changes

```bash
terraform plan -var-file=../terraform-test.tfvars -out=tfplan
```

### 5. Apply changes

```bash
terraform apply tfplan
```

## Environments

### Test (`test`)

- Used for development and testing
- Lower retention on SQS messages (4 days)
- State stored in separate S3 bucket
- Deployed on merge to `develop` branch (via GitHub Actions)

### Production (`prod`)

- Used for live customer deployments
- Higher retention on SQS messages (4 days same as test, can be adjusted)
- State stored in separate S3 bucket
- Deployed on tag from `main` branch with approval (via GitHub Actions)

## GitHub Actions Workflow

The `.github/workflows/terraform.yml` workflow:

1. **On PR to `develop` or `main`:** Runs `terraform plan`
2. **On merge to `develop`:** Applies plan to test environment
3. **On tag to `main`:** Requires approval, then applies plan to production

Environment variables and AWS credentials are managed via OIDC (no permanent keys).

## State Management

### Remote State

Terraform state is stored in S3 with:
- Versioning enabled (rollback capability)
- Encryption enabled (AES256)
- DynamoDB lock table for concurrency safety
- Public access blocked

### Disaster Recovery

To inspect or recover state:

```bash
# List state file versions
aws s3api list-object-versions --bucket tank-ai-terraform-state-test-123456789012

# Download a specific version
aws s3api get-object --bucket tank-ai-terraform-state-test-123456789012 \
  --key terraform-test.tfstate \
  --version-id <version-id> \
  terraform-test.tfstate.backup
```

## Outputs

After `terraform apply`, retrieve outputs:

```bash
terraform output sqs_ingest_queue_url
terraform output iot_sqs_role_arn
terraform output terraform_state_bucket
```

All outputs are stored in state and can be referenced by dependent resources or other Terraform modules.

## Troubleshooting

### "Resource already exists"

If you encounter this error, the resource may have been created by a previous apply. Check S3 state:

```bash
terraform refresh
terraform plan
```

### DynamoDB lock contention

If `terraform apply` hangs on lock acquisition, check for running processes:

```bash
aws dynamodb scan --table-name tank-ai-lock-test
```

Delete stuck lock items if necessary (rarely needed):

```bash
aws dynamodb delete-item --table-name tank-ai-lock-test \
  --key '{"LockID":{"S":"bucket-state-lock"}}'
```

### Credentials or region issues

Verify AWS CLI configuration:

```bash
aws sts get-caller-identity
aws configure get region
```

Ensure AWS credentials have permissions for S3, DynamoDB, SQS, and IAM.

## References

- [ADR-0007: Cloud Architecture](../docs/adr/0007-cloud.md)
- [ADR-0009: CI and Deployment](../docs/adr/0009-ci.md)
- [S-114: IoT Core rule, SQS queue](../docs/stories/S-114-iot-core-rule-sqs.md)
- [Terraform AWS Provider](https://registry.terraform.io/providers/hashicorp/aws/latest)
