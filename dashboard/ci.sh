#!/usr/bin/env bash
# CI for the dashboard component (ADR-0008: TypeScript/React SPA, Vitest).
#
# Contract (scripts/ci/run-component.sh): build, lint, run the unit tests, and
# write coverage.xml in Cobertura format in this folder. The caller runs this
# script with the working directory set to dashboard/ and then enforces the
# 80% line-coverage minimum itself, so this script must not check coverage.
#
# Run it by hand the same way CI does, from the repository root:
#   bash scripts/ci/run-component.sh dashboard
set -euo pipefail

log() { echo "==> $*"; }

install_dependencies() {
  # npm ci needs package-lock.json, which is committed, and installs exactly
  # what it pins. Fall back to npm install so a fresh clone without a lockfile
  # still builds.
  if [ -f package-lock.json ]; then
    log "Installing dependencies from package-lock.json"
    npm ci
  else
    log "No package-lock.json; installing from package.json"
    npm install
  fi
}

type_check() {
  log "Type-checking with tsc"
  npm run type-check
}

lint() {
  log "Linting with ESLint"
  ESLINT_USE_FLAT_CONFIG=false npm run lint
}

run_tests() {
  log "Running the unit tests with coverage"
  npm run coverage
  # The v8 provider names its Cobertura report cobertura-coverage.xml and the
  # name is not configurable, so copy it to the coverage.xml the runner reads.
  cp coverage/cobertura-coverage.xml coverage.xml
}

build() {
  log "Building the production bundle"
  npm run build
}

main() {
  rm -f coverage.xml
  install_dependencies
  type_check
  lint
  run_tests
  build
  log "Wrote $(pwd)/coverage.xml"
}

main "$@"
