#!/usr/bin/env bash
# Checks the Terraform files without an AWS account (S-192). TERRAFORM names the program
# if it is not on the PATH.
set -euo pipefail

export CHECKPOINT_DISABLE=1 # no question to HashiCorp about newer versions
cd "$(dirname "$0")/terraform"

run() {
  echo "==> terraform $*"
  "${TERRAFORM:-terraform}" "$@"
}

run fmt -check -diff -recursive
run init -backend=false -input=false -lockfile=readonly
run validate
run test
