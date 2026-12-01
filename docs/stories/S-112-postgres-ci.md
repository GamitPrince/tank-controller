# S-112: Add Postgres + TimescaleDB service to backend CI

- Story ID: S-112 (issue #229).
- Epic: E4 (infrastructure). Points: 2. Priority: Should. Component: backend (`backend/`), CI (`.github/workflows/ci.yml`). Review flag: one collaborator other than the author (also CODEOWNERS on `.github/`). Not a safety path. No migration, no production code, no new library.

## Goal
Run the Postgres-marked backend tests in GitHub Actions CI so coverage includes the hypertable, retention, and continuous-aggregate paths. Currently `TANKAPI_TEST_DATABASE_URL` is unset in CI and every `postgres`-marked test is skipped. This story adds a `timescale/timescaledb` Docker service to the `backend` CI job and sets the env var so those tests run on every PR that touches `backend/` or `.github/`.

## Phase check
Phase 1, infrastructure only. No firmware change, no cloud account, no paid service. Local-only restriction is lifted for CI: the throwaway-database pattern already runs locally; this story applies the same pattern in GitHub Actions.

## Decisions already made
- **S-098:** each Postgres test creates and drops a throwaway `tankai_test` database. The login used (`POSTGRES_USER` in Docker) is a superuser, so it has CREATEDB privilege by default.
- **S-100 (migration 0009):** `reading_samples` becomes a hypertable and gets a 90-day retention policy if TimescaleDB is available; the official `timescale/timescaledb` image pre-loads it.
- **S-105:** `conftest.py` pauses TimescaleDB background policies on the throwaway database to avoid a retention race; this applies in CI the same as locally.
- **ADR-0009:** GitHub Actions are restricted to GitHub-owned actions. The service image is a Docker Hub image, not a GitHub Action, so it is allowed. No third-party setup action is needed.
- **AGENTS.md § 3:** `.github/workflows/` is CODEOWNERS-protected; one approval from a non-author satisfies the check.
- **AGENTS.md § 6:** Backend PRs use the `dashboard` scope in the PR title.

## Files to create or change
- `.github/workflows/ci.yml`: add a `services:` block to the `backend` job (TimescaleDB + Postgres), set `TANKAPI_TEST_DATABASE_URL` env var on the test step, increase timeout to 20 min.
- `docs/stories/S-112-postgres-ci.md`: this file.
- `docs/stories/README.md`: add the row for S-112.
- `CHANGELOG.md`: unreleased entry.

## Interfaces touched
None.

## Acceptance criteria
- The `backend` CI job includes a `services.postgres` block running `timescale/timescaledb:2.30.0-pg18`.
- `TANKAPI_TEST_DATABASE_URL=postgresql+psycopg://tankai_dev@localhost:5432/postgres` is set for the test step.
- The Postgres-marked tests (tagged with `@pytest.mark.postgres`) execute in CI and pass.
- The 80% line-coverage gate still passes.
- No secrets, passwords, or `.env` files are added to the repository; auth uses `POSTGRES_HOST_AUTH_METHOD=trust`.

## Test plan
The PR triggers CI; the CI log shows the backend job running both SQLite and Postgres test variants, and the coverage gate passing. No bench test.

## Out of scope
- TimescaleDB in dashboard or simulator CI.
- Increasing the coverage gate above 80%.
- Adding a Docker image or Compose file to the project.
- Any change to the backend code, tests, or migrations.
- Postgres in the firmware or esp32 CI jobs.

## Open questions [Confirm]
1. **Image tag `timescale/timescaledb:2.30.0-pg18`**: matches the local development machine (AGENTS.md § 10). If this exact tag is not on Docker Hub, use the closest available `timescale/timescaledb:*-pg18` tag. `[Confirm]`
2. **Timeout**: the backend job timeout is raised from 15 to 20 min to allow for Docker image pull plus Postgres startup. `[Confirm]`

## PR checklist notes
- Tick "CI check passes": the CI check on this PR is the evidence.
- Leave "EE approval" unticked (no safety path).
- Leave "Bench test" unticked (CI is the test).
