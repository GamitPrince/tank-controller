#!/bin/bash
# Bootstrap Terraform remote state and lock infrastructure
# Run this once per environment (test, prod) BEFORE first terraform apply

set -euo pipefail

# Source config from environment
ENVIRONMENT="${1:-test}"
AWS_ACCOUNT_ID="${2:-}"
AWS_REGION="${AWS_REGION:-ap-southeast-2}"

if [ -z "$AWS_ACCOUNT_ID" ]; then
  echo "Usage: $0 <environment> <aws_account_id>"
  echo "Example: $0 test 123456789012"
  exit 1
fi

STATE_BUCKET="tank-ai-terraform-state-${ENVIRONMENT}-${AWS_ACCOUNT_ID}"
LOCK_TABLE="tank-ai-lock-${ENVIRONMENT}"

echo "Bootstrapping Terraform state for environment: $ENVIRONMENT"
echo "Account: $AWS_ACCOUNT_ID"
echo "Region: $AWS_REGION"
echo "State bucket: $STATE_BUCKET"
echo "Lock table: $LOCK_TABLE"
echo ""

# 1. Create S3 bucket for state
echo "Creating S3 bucket: $STATE_BUCKET"
aws s3api create-bucket \
  --bucket "$STATE_BUCKET" \
  --region "$AWS_REGION" \
  --create-bucket-configuration LocationConstraint="$AWS_REGION" \
  2>/dev/null || echo "Bucket may already exist"

# 2. Enable versioning on S3 bucket
echo "Enabling versioning on $STATE_BUCKET"
aws s3api put-bucket-versioning \
  --bucket "$STATE_BUCKET" \
  --versioning-configuration Status=Enabled

# 3. Enable encryption on S3 bucket
echo "Enabling encryption on $STATE_BUCKET"
aws s3api put-bucket-encryption \
  --bucket "$STATE_BUCKET" \
  --server-side-encryption-configuration '{
    "Rules": [
      {
        "ApplyServerSideEncryptionByDefault": {
          "SSEAlgorithm": "AES256"
        }
      }
    ]
  }'

# 4. Block public access
echo "Blocking public access on $STATE_BUCKET"
aws s3api put-public-access-block \
  --bucket "$STATE_BUCKET" \
  --public-access-block-configuration \
  "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true"

# 5. Create DynamoDB lock table
echo "Creating DynamoDB lock table: $LOCK_TABLE"
aws dynamodb create-table \
  --table-name "$LOCK_TABLE" \
  --attribute-definitions AttributeName=LockID,AttributeType=S \
  --key-schema AttributeName=LockID,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST \
  --region "$AWS_REGION" \
  2>/dev/null || echo "Lock table may already exist"

# 6. Wait for table to be active
echo "Waiting for lock table to be active..."
aws dynamodb wait table-exists \
  --table-name "$LOCK_TABLE" \
  --region "$AWS_REGION"

echo ""
echo "Bootstrap complete!"
echo ""
echo "Next steps:"
echo "1. Copy infrastructure/terraform-${ENVIRONMENT}.tfvars.example to terraform-${ENVIRONMENT}.tfvars"
echo "2. Update terraform-${ENVIRONMENT}.tfvars with your AWS account ID and settings"
echo "3. Run: cd infrastructure/terraform"
echo "4. Run: terraform init -backend-config=\"bucket=$STATE_BUCKET\" -backend-config=\"key=terraform-${ENVIRONMENT}.tfstate\" -backend-config=\"region=$AWS_REGION\" -backend-config=\"dynamodb_table=$LOCK_TABLE\""
echo "5. Run: terraform plan -var-file=../terraform-${ENVIRONMENT}.tfvars"
