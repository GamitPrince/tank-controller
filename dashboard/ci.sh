#!/usr/bin/env bash
# CI for the dashboard component (ADR-0008: TypeScript/React SPA).
#
# Contract (scripts/ci/run-component.sh): build, lint, run the unit tests, and
# write coverage.xml in Cobertura format in this folder. The caller runs this
# script with the working directory set to dashboard/ and then enforces the
# 80% line-coverage minimum itself.
#
# Run it by hand the same way CI does, from the repository root:
#   bash scripts/ci/run-component.sh dashboard
#
# On Windows run it in Git Bash (AGENTS.md section 3).
set -euo pipefail

log() { echo "==> $*"; }

install_dependencies() {
  # npm ci installs exactly what package-lock.json pins, and fails if the lock
  # file and package.json disagree. That keeps CI and a developer's machine on
  # the same tree.
  log "Installing pinned dependencies with npm ci"
  npm ci --no-audit --no-fund
}

lint() {
  log "Checking formatting"
  npm run --silent format:check
  log "Linting"
  npm run --silent lint
}

typecheck_and_build() {
  # tsc --build type-checks the application and the test files; vite build
  # proves the SPA actually bundles.
  log "Type-checking and building"
  npm run --silent build
}

run_tests() {
  log "Running the unit tests with coverage"
  npm run --silent test:coverage
  # Vitest will not write into the project root, so the report lands in
  # coverage/ and is copied to where the gate looks for it.
  cp coverage/coverage.xml coverage.xml
}

main() {
  rm -rf coverage.xml coverage
  install_dependencies
  lint
  typecheck_and_build
  run_tests
  log "Wrote $(pwd)/coverage.xml"
}

main "$@"
