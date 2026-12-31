#!/usr/bin/env bash
# The first thing that runs in a new AWS account, before the first terraform apply: sets the
# monthly budget with its alerts (ADR-0007 decision 10), then makes the S3 bucket for
# Terraform's state. Can be run again. Run by the tech lead only, never by an agent.
set -euo pipefail

if [ $# -ne 4 ] || [[ ! "$1" =~ ^(test|prod)$ ]] || [[ ! "$3" =~ ^[1-9][0-9]*$ ]] ||
  [[ ! "$4" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$ ]]; then
  echo "Usage: $0 <test|prod> <aws_account_id> <US dollars a month> <email for the alerts>"
  echo "Example: $0 test 123456789012 50 name@example.com"
  exit 1
fi

ENVIRONMENT="$1"
AWS_ACCOUNT_ID="$2"
BUDGET_USD="$3"
ALERT_EMAIL="$4"
AWS_REGION="${AWS_REGION:-ap-south-1}"
STATE_BUCKET="tank-ai-terraform-state-${ENVIRONMENT}-${AWS_ACCOUNT_ID}"
BUDGET_NAME="tank-ai-${ENVIRONMENT}"
# Credits are not subtracted, so spending shows while they still pay for it.
BUDGET="{\"BudgetName\": \"$BUDGET_NAME\", \"BudgetType\": \"COST\", \"TimeUnit\": \"MONTHLY\",
  \"BudgetLimit\": {\"Amount\": \"$BUDGET_USD\", \"Unit\": \"USD\"},
  \"CostTypes\": {\"IncludeCredit\": false}}"

budgets() {
  local command="$1"
  shift
  # There is one budget service for all regions, and it answers in us-east-1.
  aws budgets "$command" --account-id "$AWS_ACCOUNT_ID" --region us-east-1 "$@"
}

# An email when the actual or the forecast cost passes this percentage of the budget.
alert() {
  echo "{\"Notification\": {\"NotificationType\": \"$1\", \"ComparisonOperator\": \"GREATER_THAN\",
    \"Threshold\": $2, \"ThresholdType\": \"PERCENTAGE\"},
    \"Subscribers\": [{\"SubscriptionType\": \"EMAIL\", \"Address\": \"$ALERT_EMAIL\"}]}"
}

set_budget() {
  local answer
  if answer="$(budgets describe-budget --budget-name "$BUDGET_NAME" 2>&1)"; then
    budgets update-budget --new-budget "$BUDGET"
    echo "The budget $BUDGET_NAME exists already and is now $BUDGET_USD US dollars a month."
    echo "Its email addresses stay as they are; change them in the AWS console."
  elif [[ "$answer" == *NotFoundException* ]]; then
    budgets create-budget --budget "$BUDGET" --notifications-with-subscribers \
      "[$(alert ACTUAL 50), $(alert ACTUAL 80), $(alert ACTUAL 100), $(alert FORECASTED 100)]"
    echo "Set the budget $BUDGET_NAME: $BUDGET_USD US dollars a month"
  else
    echo "$answer" >&2
    echo "Could not look for the budget. Nothing was changed." >&2
    return 1
  fi
}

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

set_budget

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
