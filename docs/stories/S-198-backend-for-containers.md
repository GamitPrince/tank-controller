# S-198: The backend fit for containers

- **Story ID:** S-198 (issue #427, step 3 of [S-196](S-196-backend-on-aws.md)). Points: 2
- **Status:** covered by the tech lead's approval of S-196 on 31 Dec 2026
- **Component:** backend (`backend/`), title scope `dashboard`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed

## Goal

The backend's parts can run as containers that AWS starts, stops and replaces: the audit copy misses no day, all parts together stay below the database's connection limit, and the consumer stops cleanly.

## Phase check

Phase 1, read-only for plant data. Nothing is sent to a device. Code only: no cloud account, nothing applied, nothing paid for.

## Decisions already made

- **S-196, step 3:** the audit copy as a daily job that copies the last 7 finished days, without a new right. `apscheduler` goes. One consumer.
- **ADR-0008 decision 4:** the daily audit copy is write-once. **S-194:** the backend may only add objects to the bucket.
- **S-179:** `tankapi_app` may have 20 connections. **S-191:** the consumer replaces a closed connection, and its errors hide the values of a statement.

## How it works

### 1. The audit copy

`python -m tankapi.audit_copy` copies the last 7 finished UTC days, one object per day, and ends. The web app no longer does it.

- **The same day again** gives the same bytes, because the entries never change and are written in a fixed order. In the write-once bucket, writing an object again adds a version; the earlier one stays, and nobody can delete it before its time. So a later run or a second one at the same time cannot damage a copy. Each day's file ends up with 7 equal versions.
- **A day that fails** does not hold up the others. The job then ends with error code 1 and names the days.
- **After more than 7 days without a successful run,** the older days are not made up by themselves. Their entries are still in the database, where nothing deletes them. An alarm for a failed job is a later story (S-196).

### 2. Database connections

| Part | Connections each | Running at most | Together |
|---|---|---|---|
| Web API | 3 | 4: two old and two new ones during a replacement | 12 |
| Consumer | 1 | 2: old and new | 2 |
| Audit copy | 1 | 2: the daily one and one started by hand | 2 |
| **All** | | | **16 of 20** |

The 4 left are for connections of a killed container that the database has not noticed yet. More than 2 web containers, or more consumers, need this sum again. A test does it.

All three use one function, `make_engine` in `session.py`, which took over what S-191 gave the consumer. Two faults came up while the limit was made smaller:

| Finding | Solved by |
|---|---|
| **Requests could block each other.** A request of our own staff held one connection for the answer and needed a second one for its audit entry. Waiting requests could also take all 40 worker threads, so the ones with a connection could not finish. With 3 connections and 150 requests at once, requests failed after 30 s | A request waits for its turn without a worker thread, gives its connection back before the audit entry is written, and one connection stays free for those entries |
| **PostgreSQL's errors still quoted the refused row.** Its `DETAIL` line has the values, also in the consumer since S-191 | The line is taken out of the error before anything can log it |

### 3. A clean stop

- **The signal arrives.** A container's first process only gets SIGTERM if it listens to it. The consumer does now. Uvicorn does so by itself.
- **The batch in hand is finished,** up to ten messages, about 2.5 s on the small container (S-196). Its messages are deleted from the queue, and no more are fetched. If it was waiting for messages, it still deals with what that wait brings.
- **Waiting for messages takes 5 s at most,** instead of 20. With an empty queue that is four times as many calls, about 520,000 a month, which cost cents. The wait is not cut short on purpose: SQS could still hand messages to the abandoned call, and they would be away for 5 minutes. A pause after an error ends within 1 s.
- **Together** about 8 s of the 30 s that AWS gives.
- **If a batch takes longer,** for example because the archive hardly answers, AWS ends the process after 30 s. Nothing is lost: what was not deleted comes back after 5 minutes, and what was already stored is skipped. But scans that come back late may be older than ones already judged, and then their alarms are missing from the history (S-196).

## Files to create or change

| File | Change |
|---|---|
| `backend/tankapi/audit_copy.py`, `main.py` | The job; the scheduler goes |
| `backend/tankapi/session.py` | The engines with their limits, the one way to a session |
| The ten files with endpoints in `backend/tankapi/` | Use that way; two lines each |
| `backend/tankapi/consumer.py` | The stop, the shorter wait, the shared engine |
| `backend/requirements.txt`, `requirements-dev.txt` | Without `apscheduler` |
| `backend/tests/test_audit_copy.py`, `test_consumer.py`, `test_session.py` (new), `consumer_process.py` (new) | Tests |
| `backend/README.md`, `backend/env.example` | How to run the job, the settings |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story; S-197 becomes Done |

`TANKAPI_AUDIT_COPY_ENABLED` and `TANKAPI_AUDIT_COPY_SCHEDULE_HOUR` are gone.

## Interfaces touched

None in `interfaces/`. No endpoint and no migration.

## Acceptance criteria

1. Two web containers make no double audit copy, and a day without any container is copied later (S-196, criterion 8).
2. The same day again, and two runs at once, add the same bytes. A failed day ends the job with an error code.
3. All containers together stay below the limit of `tankapi_app`, also during a replacement (S-196, criterion 9).
4. 100 staff requests at once are all answered over 3 connections.
5. A connection that the database closed is replaced. No error text holds a value of the refused row.
6. SIGTERM ends the consumer after the batch in hand, also as the first process, and its messages are deleted.
7. The backend component passes on SQLite and PostgreSQL, with at least 80 % coverage.

## Test plan

- **Automatic:** pytest on SQLite and PostgreSQL, with a mocked queue and bucket. The stop inside one process on every system.
- **On Linux:** a real SIGTERM to a process of its own, which CI runs on Ubuntu; Windows has none. By hand in WSL, the same as the first process of its own namespace, as in a container.
- **Later, with an account:** that AWS stops and restarts the containers as expected, and the real write-once bucket.

## Results

On 1 Jan 2027, on a Windows PC with PostgreSQL 18.6 and TimescaleDB 2.30.0.

| Check | Result |
|---|---|
| Backend component on SQLite | 843 passed |
| PostgreSQL tests with the usual login `tankai_dev` | 367 passed, 8 skipped (the ones that make roles, which CI runs) |
| Coverage, both together | 98 % |
| A real SIGTERM in WSL, with somewhat older libraries than ours, because its Python is older | The process finished its ten messages, left the other two in the queue and ended with code 0 |
| The same as the first process of its own namespace | The same. Without the listener it ignored the signal and had to be killed |
| 150 staff requests at once against a real server on PostgreSQL | With 3 connections alone, requests failed after 30 s. With the turns, 100 at once are all answered, now a test on both databases |
| 16 rules broken on purpose, one at a time | 15 times the tests failed. The connection kept free for audit entries made no difference in the test, because giving the connection back early already solves the common case |

**Checked for the write-once bucket:** S3 wants a checksum with every object under a lock, and our version of the AWS library sends one. The real bucket was not tried.

**Not shown:** the image itself, which CI builds, and everything that needs an AWS account.

## Out of scope

- Steps 4 to 6 of S-196, more than one consumer, and an alarm when a job fails.
- **Known fault, not fixed here:** `tankapi_app` may not store a device claim or limits (S-196).

## Open questions

None. S-196's recommendations are approved.

## PR checklist notes

Branch `feature/S-198-backend-for-containers`, title `feat(dashboard): make the backend fit for containers (S-198)`. No `safety` label. S-199 changes the same status files; whichever is merged second takes `develop` in first. No merge and no auto-merge by the agent.
