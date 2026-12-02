# S-115: Docker image for the backend

**Story ID:** S-115
**GitHub issue:** #235
**Component:** backend (dashboard scope in pr-policy)
**Phase check:** Phase 1 infrastructure. No firmware change, no hardware write path, no device commands.
**Review flags:** One non-author collaborator approval required. No safety paths touched.

---

## Goal

Produce a minimal, reproducible Docker image for the FastAPI backend that
CI can build on every pull request and push to GitHub Container Registry
(ghcr.io) on merges to `develop` and on release tags.

---

## Decisions already made

- Images go to GitHub Container Registry (ADR-0007 / AGENTS.md section 6).
- Tags: semantic version + commit SHA; release tags are never overwritten
  (ADR-0007 / AGENTS.md section 6).
- GitHub Actions: GitHub-owned actions only; `run:` steps for Docker
  commands (ADR-0009, AGENTS.md section 3).
- Login via `GITHUB_TOKEN` — short-lived, no permanent keys stored
  (ADR-0009).
- Backend package name: `tankapi`; ASGI entry point: `tankapi.main:app`
  (S-066).

## Decisions made in this story

1. **Base image:** `python:3.12-slim` — matches the development Python,
   minimal attack surface.
2. **Runtime user:** `appuser` (uid 1000) — no process runs as root inside
   the container.
3. **Dependency installation:** `backend/requirements.txt` pins the runtime
   packages (extracted from `requirements-dev.txt`); dev deps are excluded.
   The package itself is then installed with `--no-deps` so its metadata
   (`importlib.metadata.version`) is available to `main.py` at import time.
4. **Image name:** `ghcr.io/gamitprince/tank-controller/backend`.
5. **Tag scheme:**
   - Push to `develop` → `sha-<7-char commit>`
   - Push of `v*.*.*` tag from `main` → `<version>` and `sha-<7-char commit>`;
     idempotent: skipped if that version tag already exists in the registry.
   - Pull request → build and smoke-test only, no push.
6. **Smoke test:** import `tankapi.main.app` inside a throwaway container
   with a SQLite `TANKAPI_DATABASE_URL`; confirms the image is importable
   and that all required packages are present.
7. **Workflow file:** `.github/workflows/backend-docker.yml` (new file).
   This story explicitly authorises editing `.github/workflows/`.

---

## Files to create or change

| Path | Change |
|---|---|
| `docs/stories/S-115-docker-backend.md` | This spec (new) |
| `backend/requirements.txt` | Pinned runtime deps only (new) |
| `backend/Dockerfile` | Multi-stage production image (new) |
| `backend/.dockerignore` | Exclude dev artefacts (new) |
| `.github/workflows/backend-docker.yml` | Build/push workflow (new) |
| `CHANGELOG.md` | New entry under `[Unreleased]` |
| `docs/stories/README.md` | New row for S-115 |

No `backend/tankapi/` Python change. No Alembic migration. No change to
`ci.yml` or any existing workflow.

---

## Acceptance criteria

1. `docker build backend/` succeeds from the repository root (verified in
   CI; Docker is not installed on the development machine).
2. The smoke test (`python -c "from tankapi.main import app; print('ok')"`)
   passes inside the built image with only `TANKAPI_DATABASE_URL` set.
3. On a PR, the workflow builds and smoke-tests; it does not push.
4. On a push to `develop`, the workflow pushes
   `ghcr.io/gamitprince/tank-controller/backend:sha-<short>` to ghcr.io.
5. On a semver tag push, the workflow pushes both the version tag and the
   SHA tag; a second push of the same tag is a no-op.
6. No secrets are baked into the image; no `.env` file is included.
7. The image runs as `appuser`, not root.

---

## Test plan

CI builds and smoke-tests the image on every pull request. Pushing and
tag-idempotency are tested on merge to `develop` and on a tag push; both
are verified in the CI run logs.

---

## Out of scope

- Terraform or ECS/EKS deployment.
- Production environment variables (database URL, auth issuer, queue URL) — these come from the environment at run time, never from the image.
- TimescaleDB or PostgreSQL in the image; the image is agnostic to the database engine.

---

## Open questions

None. `[Confirm]` — ghcr.io package visibility defaults to private; the
tech lead may want to set it to public after the first push.

---

## PR checklist notes

- EE approval: n/a (no safety paths, no hardware change).
- Bench test: n/a (infrastructure only; CI is the test).
- All other checklist items: applicable and ticked.
