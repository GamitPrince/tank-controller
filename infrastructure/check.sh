#!/usr/bin/env bash
# Checks the Terraform files without an AWS account (S-192). TERRAFORM names the program
# if it is not on the PATH.
set -euo pipefail

export CHECKPOINT_DISABLE=1 # no question to HashiCorp about newer versions

# No test may use an AWS login, also not by mistake (S-208): hide the one that this PC may have.
for name in "${!AWS_@}"; do unset "$name"; done
export AWS_CONFIG_FILE=/nonexistent AWS_SHARED_CREDENTIALS_FILE=/nonexistent AWS_EC2_METADATA_DISABLED=true

cd "$(dirname "$0")/terraform"

run() {
  echo "==> terraform $*"
  "${TERRAFORM:-terraform}" "$@"
}

echo "==> the two CloudFront functions"
node --test ../cloudfront/functions.test.mjs

run fmt -check -diff -recursive
run init -backend=false -input=false -lockfile=readonly
run validate
run test
