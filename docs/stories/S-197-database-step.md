# S-197: The image can prepare a database

- **Story ID:** S-197 (issue #419, step 2 of [S-196](S-196-backend-on-aws.md)). Points: 3
- **Status:** covered by the tech lead's approval of S-196 on 31 Dec 2026
- **Component:** backend (`backend/`), title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` is not changed. One workflow under `.github/`, approved in S-196 (decision 11)

## Goal

The backend's image brings a database to the state the backend needs, with one command that can be repeated at any time: `python -m tankapi.migrate`.

## Phase check

Phase 1, read-only for plant data. Tables, a login and its rights in our own database. Nothing is sent to a device. Code only: no cloud account, nothing applied, nothing paid for.

## Decisions already made

- **S-196, "The database step":** the three parts and their order, the password from the environment and sent only in scrambled form (SCRAM), the address from separate settings, `verify-full`.
- **S-179:** the owner of the tables is not a superuser. The backend logs in as `tankapi_app`, which has only the rights of `tankapi_backend`.
- **S-104:** the grants are a script that is run again after every migration.
- **ADR-0005 rule 9:** no secret in the repository.

## How it works

| Part | What happens | If it fails |
|---|---|---|
| 0. Lock | A second step on the same database stops at once | Nothing was changed |
| 1. `alembic upgrade head` | All missing migrations in one transaction | The database stays at the old version |
| 2. Login, password and rights | `backend-login.sql`, the password, `backend-role-grants.sql`, together in one transaction | The old login, password and rights stay |

So a step that stopped half way is finished by running it again.

- **Settings:** `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER` and `PGPASSWORD` are the owner's, read by the driver itself. `TANKAPI_APP_PASSWORD` is the password for `tankapi_app`. No address with a password in it is ever made.
- **Encryption:** `verify-full` unless `PGSSLMODE` says otherwise, and anything weaker is refused for a server that is not on the same machine. The image sets `verify-full` and the list of certificates for all its start commands.
- **While the backend runs:** without a new migration, the step does not disturb it; its rights are never missing for a moment. After a changed password, open connections go on and new ones need the new password, so restart the services. With a new migration, stop the consumer and the web API first (S-196). If something still holds a table, the step gives up after 10 seconds and changes nothing, instead of blocking the backend. A server that does not answer is given up after 15 seconds.
- **`tankapi_app` or `tankapi_backend` with more rights than ours,** for example made by hand as an administrator: the step stops and says so.
- **An older image on a newer database** stops at part 1.

## Files to create or change

| File | Change |
|---|---|
| `backend/tankapi/migrate.py` (new) | The step |
| `backend/sql/backend-login.sql` | Can be repeated; checks for too many rights |
| `backend/Dockerfile`, `backend/.dockerignore` | Migrations, `alembic.ini`, SQL files, `verify-full` |
| `.github/workflows/backend-docker.yml` | Its check of the image only |
| `backend/tests/test_migrate.py` (new), `test_backend_role.py` | Tests; the check of the rights also takes another role's name |
| `backend/README.md`, `backend/env.example` | How to run it, the settings |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story; S-196 becomes Done |

## Interfaces touched

None in `interfaces/`. No endpoint and no migration.

## Acceptance criteria

1. The step brings an empty PostgreSQL to the newest state, run by an owner who is not a superuser, with a login that has exactly the rights of `test_backend_role.py` (S-196, criterion 6).
2. A second run changes nothing. With a new password, only the new one works afterwards.
3. No password is in a log line, an error message, a process list or the server's log. A test looks for a made-up one (S-196, criterion 7).
4. A step that failed half way leaves the old rights and password, and the next run finishes it.
5. Two at once: the second one stops. A running backend keeps working.
6. An unencrypted or unchecked connection to another machine is refused.
7. CI's check of the image fails if a migration, a SQL file, the list of certificates or a start command is missing.
8. The backend component passes on SQLite and PostgreSQL, with at least 80 % coverage.

## Test plan

- **Automatic:** `tests/test_migrate.py`. The tests on PostgreSQL need a login that is a superuser, as in CI. They make an owner, a login and a role under **names of their own** and drop them afterwards, because roles belong to the whole server. With a lesser login, like `tankai_dev` on the tech lead's PC, they are skipped.
- **By hand:** the real names, a real login by password, and `verify-full` with a right and a wrong certificate, on a throwaway PostgreSQL in a temporary folder.
- **CI:** builds the image and looks inside. There is no Docker on the development PC.
- **Later, with an account:** the same on Tiger Cloud in Mumbai.

## Results

On 31 Dec 2026, on a Windows PC with PostgreSQL 18.6 and TimescaleDB 2.30.0.

| Check | Result |
|---|---|
| Backend component on SQLite | 834 passed, coverage 96.2 % |
| PostgreSQL tests as a superuser, like CI, on a throwaway server | All 371 passed; `migrate.py` covered completely |
| PostgreSQL tests with the usual login `tankai_dev` | 356 passed, 8 skipped (the ones that make roles) |
| By hand, real names, owner without superuser rights, `verify-full` | Empty database to newest state in 3 s. `tankapi_app` logs in with its password, and after a change only with the new one. Deleting, making tables and making roles are refused |
| A wrong certificate, or another host name than in it | Refused |
| The server's log with every statement written down | Only the scrambled form of the password |
| 14 rules broken on purpose, one at a time | A test failed each time |
| The workflow's check, against a folder in place of the image | Passes; fails without a migration, a SQL file or the certificates |

**A finding:** a password with a letter like `é` reached the server in another encoding when the driver read it from the settings on Windows, and the login failed. So the step accepts only plain letters, digits and signs.

**Not shown:** the image itself, which CI builds, and the step run from inside the image against a database. The first time is in the test account, on Tiger Cloud.

## Out of scope

- Steps 3 to 6 of S-196.
- **Known fault, not fixed here:** `tankapi_app` may not store a device claim or limits, because the grants do not allow it (S-196). Needed before the first customer.
- Stopping and starting the services around a migration, and an automatic deployment.

## Open questions

None. S-196's recommendations are approved.

## PR checklist notes

Branch `feature/S-197-database-step`, title `feat(dashboard): let the image prepare a database (S-197)`. No `safety` label. No merge and no auto-merge by the agent.
