#!/usr/bin/env bash
# Makes the S3 bucket for Terraform's state, once per AWS account and before the first
# terraform apply. Can be run again. Run by the tech lead only, never by an agent.
set -euo pipefail

if [ $# -ne 2 ] || [[ ! "$1" =~ ^(test|prod)$ ]]; then
  echo "Usage: $0 <test|prod> <aws_account_id>"
  echo "Example: $0 test 123456789012"
  exit 1
fi

ENVIRONMENT="$1"
AWS_ACCOUNT_ID="$2"
AWS_REGION="${AWS_REGION:-ap-south-1}"
STATE_BUCKET="tank-ai-terraform-state-${ENVIRONMENT}-${AWS_ACCOUNT_ID}"

# Every command names the owner, so it fails on a bucket of somebody else.
s3() {
  local command="$1"
  shift
  aws s3api "$command" --bucket "$STATE_BUCKET" --region "$AWS_REGION" \
    --expected-bucket-owner "$AWS_ACCOUNT_ID" "$@"
}

LOGIN_ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
if [ "$LOGIN_ACCOUNT" != "$AWS_ACCOUNT_ID" ]; then
  echo "This login belongs to another AWS account. Nothing was changed." >&2
  exit 1
fi

if s3 head-bucket 2>/dev/null; then
  echo "The bucket $STATE_BUCKET exists already"
else
  echo "Creating the bucket $STATE_BUCKET in $AWS_REGION"
  aws s3api create-bucket --bucket "$STATE_BUCKET" --region "$AWS_REGION" \
    --create-bucket-configuration "LocationConstraint=$AWS_REGION"
fi

echo "Blocking public access"
s3 put-public-access-block --public-access-block-configuration \
  "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true"

echo "Turning on versions, encryption and the deletion of old versions after 90 days"
s3 put-bucket-versioning --versioning-configuration Status=Enabled
s3 put-bucket-encryption --server-side-encryption-configuration \
  '{"Rules": [{"ApplyServerSideEncryptionByDefault": {"SSEAlgorithm": "AES256"}}]}'
s3 put-bucket-lifecycle-configuration --lifecycle-configuration \
  '{"Rules": [{"ID": "delete-old-versions", "Status": "Enabled", "Filter": {},
    "NoncurrentVersionExpiration": {"NoncurrentDays": 90}}]}'

echo "Done. Next: \"Set up an environment\" in infrastructure/README.md"
