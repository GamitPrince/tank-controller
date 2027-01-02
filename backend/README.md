# backend

The Tank-AI cloud backend: a Python FastAPI app (ADR-0008, and ADR-0008 amendment 2 for the folder). Phase 1 is read-only: it will receive and serve plant data and never commands a device.

So far it is a skeleton (S-066) with one endpoint, `GET /health`, which returns `{"status": "ok", "version": "<app version>"}`. The version comes from `pyproject.toml`. Everything runs locally; no cloud account is used (ADR-0007's three gates).

`tankapi.records.decode_message` (S-067) decodes one MQTT message, a CBOR batch of one to five records (`interfaces/records.cddl`), into typed scan and gap records, or raises `DecodeError` naming the record and the reason.

`tankapi.db` maps scan records and their readings (S-068, `migrations/versions/0001_records.py`; each reading in one of two tables since S-184, see TimescaleDB below) and gap records (S-069, `0002_gap_records.py`) to their tables, with check constraints that keep a faulted reading without a value. `tankapi.store.store_message` (S-070) writes the records of one decoded message in one transaction, all or none, and skips a scan whose device, boot ID and sequence are already stored, or a gap identical to a stored one, so a message delivered twice stores nothing new. `tankapi.ingest.ingest_message` (S-071) takes one MQTT message's topic and payload, refuses a topic other than `tank/{device_id}/records`, a payload that does not decode, or a record from another device (nothing written, logged without the payload), and stores the rest with `store_message`. The queue consumer (below) calls it. `GET /v1/devices/{device_id}/readings?signal=<id>&from=<t>&to=<t>` (S-072, `tankapi.readings`) returns one signal's stored readings in `[from, to)` (Unix seconds, up to one hour), each with quality and age, plus the gaps that overlap the range; it reads the database named by `TANKAPI_DATABASE_URL`. Every `/v1` request needs a Cognito access token (S-075, `tankapi.auth`). A customer's caller sees only scans taken while the device was on that customer's tanks, no untimed scans (`untimed` is null) and only gaps lying wholly in that time; any other device or time gets the same 404 as an unknown device (S-078). Service, our staff, sees everything, and every service request is recorded in the audit trail (S-080, `tankapi.audit`), refused ones included; the API still runs locally only until the blockers in S-080's spec are done. `tankapi.db` also maps the append-only audit table `audit_entries` (S-079, `0004_audit_entries.py`), whose triggers refuse UPDATE and DELETE. `tankapi.db` also maps who owns each device (S-073, `0003_ownership.py`): customers, plants, tanks, devices, and device-to-tank assignments dated so that a move keeps the old one. `tankapi.ownership` (S-074) reads them: `owner_now` and `owner_at` return a device's customer, plant and tank, now or at a scan's time, or say it is unclaimed at that time or unknown, and raise if assignments overlap. `customer_windows` (S-077) gives the stretches of time in which a device was on one customer's tanks within a range, with the same answer as `owner_at` for every second, and refuses a device whose assignments overlap anywhere. Nothing writes them yet; the readings endpoint calls `customer_windows`. `tankapi.level.compute_level` (S-082) turns one radar reading (signal 1001) into a level height, level % and volume from a tank's transducer range and strapping table, or gives an explicit `fault`, `out_of_range` or `stale` status with no figures; every result carries the table version and the calculation version. Nothing calls it yet and no table is stored yet. `tankapi.liveness` (S-083) says whether a stored reading is `live`, `stale` or `time-unknown` against the server clock, with thresholds from `TANKAPI_STALE_ALLOWANCE_S`, `TANKAPI_STALE_AGE_FACTOR` and `TANKAPI_CLOCK_AHEAD_S` (defaults in the module). `GET /v1/devices/{device_id}/latest` (S-084, `tankapi.latest`) returns each signal's newest value with its `liveness`, and the device's own state, for a live view; a customer sees it only while the device is on one of their tanks. `tankapi.db` also maps each tank's level configuration with its history (S-085, `0005_level_configurations.py`): transducer range, full height and strapping points, whose rows the database refuses unless each rises over the one before. `tankapi.level_config.level_config_at` (S-086) returns the configuration in force at a given time, and `/latest` returns `level`: level % and volume computed on read from the newest radar reading with the configuration of the tank the device was on then, or a status saying why there are none (`tankapi.tank_level`). Nothing writes the configuration outside the tests yet. `tankapi.db` also maps each tank's advisory alarm thresholds with their history (S-087, `0006_alarm_thresholds.py`), refusing one on a device contact. `tankapi.alarm_rules.evaluate` (S-088) judges one reading or level % against one threshold: normal, high, low, or `cannot_evaluate` for a fault, stale, untimed or missing value. `alarm_events` (S-089, `0007_alarm_events.py`) is the append-only alarm history, one row per change of state, and `tankapi.thresholds.thresholds_at` gives a tank's thresholds at a scan's time. Ingest records them (S-090, `tankapi.alarm_events`): each new scan is judged against the thresholds in force at its own time, in the ingest transaction, and a row is added only when an alarm's state changes. `GET /v1/plants` (S-213, `tankapi.plants`) lists the caller's plants with their tanks and the devices on them now. `GET /v1/tanks/{tank_id}/alarms` (S-091, `tankapi.alarm_history`) reads a tank's events back, newest first, to the tank's own customer and to service. `alarm_acknowledgements` (S-092, `0008_alarm_acknowledgements.py`) is the append-only record of who acknowledged a raised event and when, at most once. `POST /v1/alarms/{event_id}/acknowledgement` (S-093, `tankapi.alarm_acknowledge`) writes it for a customer's operator, maintenance or admin, for a raise still in force; it changes nothing about the alarm. The history shows each event's acknowledgement, or null (S-094). `config_changes` (S-101, `0010_config_changes.py`) is the append-only log of every change to a tank's alarm thresholds or level configuration: who, role (admin or service), server time, tank, and the values before and after as JSON. Since S-209 (`0019_claims_and_limits_log.py`) it also holds every device claim and move and every change of a tank's or plant's limits, and a claim beyond `max_devices` of the tank or plant gets 409. `PUT /v1/tanks/{tank_id}/alarm-thresholds` (S-102, `tankapi.threshold_edit`) sets one alarm's threshold for the tank's own admin or for service: the row in force is closed at the server's second and the new one holds from it, so an older scan is still judged by the old limit, and the change goes in `config_changes` in the same transaction. Operator and maintenance get 403. `PUT /v1/tanks/{tank_id}/level-configuration` (S-103, `tankapi.level_config_edit`) does the same for the tank's transducer range, full height and strapping table: the server picks the next version, the body must make a valid `StrappingTable` whose range spans the whole tank (0 mm at 4 mA, the full height at 20 mA, S-107), and a reading from before the change keeps the old configuration. `GET /v1/tanks/{tank_id}/config-changes?from=<t>&to=<t>&limit=<n>` (S-108, `tankapi.config_change_history`) reads that log back: the changes of the tank and of its plant's limits, and the devices that came or left, whose server time `at_unix_ms` is in `[from, to)` (Unix **milliseconds**, up to 31 days), newest first, at most `limit`, with `more` saying whether older ones were left out, and `before`/`after` parsed from JSON text into structured values; it is scoped as the alarm history is (the tank's own customer — any role — and service), read-only, and writes nothing. `GET` on those two paths (S-216) returns the alarm thresholds and the level configuration in force now, to every role of the tank's customer and to service: `{"thresholds": []}` and `{"configuration": null}` when nothing is set. Nothing in the backend writes to a device. Create the tables in a local database from `backend/` (the URL is never written in the repository):

```bash
TANKAPI_DATABASE_URL="sqlite:///$TEMP/tankapi.db" .venv/Scripts/python.exe -m alembic upgrade head
```

## Run the tests

The same way CI does, from the repository root. It creates `backend/.venv`, installs the pinned `requirements-dev.txt`, runs the ruff lint and format checks, runs pytest, and writes `backend/coverage.xml`; the 80% line-coverage gate applies.

Windows (Git Bash; `python3` is often a Microsoft Store stub, so name the interpreter):

```bash
PYTHON=python bash scripts/ci/run-component.sh backend
```

Ubuntu:

```bash
bash scripts/ci/run-component.sh backend
```

### Also on PostgreSQL (S-098)

Tests marked `postgres` (the migrations, the stored records, ingest, the audit trail and the alarm tables) run on SQLite and also on a PostgreSQL server when `TANKAPI_TEST_DATABASE_URL` is set; without it their Postgres runs are skipped, which is how CI runs today. `tests/test_postgres.py` adds what only a server shows: TRUNCATE refused on the three append-only tables, and the backend role's rights. Each Postgres test creates a database named `tankai_test`, migrates it and drops it afterwards. If a database of that name already exists the test fails instead of using or dropping it. Tests cannot run in parallel against one server.

One-time setup, done by hand by the database administrator as `postgres` (choose the password yourself; it is never written in the repository or in chat):

```sql
CREATE ROLE tankai_dev LOGIN CREATEDB PASSWORD '<choose one>';
CREATE ROLE tankapi_backend NOLOGIN;
GRANT tankapi_backend TO tankai_dev;
```

Put the password in libpq's password file, `%APPDATA%\postgresql\pgpass.conf` on Windows or `~/.pgpass` (mode 0600) on Ubuntu, as one line: `localhost:5432:*:tankai_dev:<the same password>`. Then run the tests with a URL that carries no password:

```bash
TANKAPI_TEST_DATABASE_URL="postgresql+psycopg://tankai_dev@localhost:5432/postgres" PYTHON=python bash scripts/ci/run-component.sh backend
```

The backend role holds exactly what the backend's code runs, on every table (S-098, S-104). `sql/backend-role-grants.sql` takes everything back, then grants SELECT on the ownership tables, and there only what a claim and the limits write (S-203): INSERT on `devices` and `device_assignments`, and UPDATE of `valid_to_unix_s` alone on `device_assignments` and of `limits` alone on `plants` and `tanks`; SELECT and INSERT on the record tables (the `reading_samples` hypertable included), the strapping points and the four append-only tables; SELECT, INSERT and UPDATE of `valid_to_unix_s` alone on `alarm_thresholds` and `level_configurations`; the same with `scans` alone on `daily_scan_counts` (S-190); and USAGE on the sequences those inserts draw from. Nothing on `alembic_version` or `reading_minutes`, and no DELETE, TRUNCATE, REFERENCES or TRIGGER anywhere. Run it as the table owner after `alembic upgrade head`, and again after every migration; the tests run it the same way. The role owns nothing, so it runs no DDL and cannot drop the append-only triggers. Each table's decision is also in `tests/test_backend_role.py`, whose guard fails in CI when a new table has none: add the table to both.

### On a server with one database: Tiger Cloud (S-179)

Tiger Cloud allows one database per service, so the tests cannot make `tankai_test` there. Set `TANKAPI_TEST_DEDICATED_DATABASE_URL` instead of `TANKAPI_TEST_DATABASE_URL`. **The database must be used for nothing else:** a test fails and touches nothing if it finds a table or a function there, and drops our own tables afterwards.

- Host, port and login name are in the PostgreSQL service file (`%APPDATA%\postgresql\.pg_service.conf`, with `sslmode=verify-full`), and the password is in `pgpass.conf`. The URL then names only the service: `postgresql+psycopg:///?service=<name>`.
- On Windows, name the list of trusted certificates: `export PGSSLROOTCERT="$(python -c 'import certifi; print(certifi.where())')"`.
- `python -m tankapi.migrate` (below) prepares it, the backend's login `tankapi_app` included.
- Each test takes about 45 seconds over a long distance. Run one test file at a time.
- `bench/README.md` describes the measurements.

### The database step (S-197)

```bash
python -m tankapi.migrate
```

Run as the owner of the tables, it brings a database to the state the backend needs: the newest migrations, the login `tankapi_app` with the password from `TANKAPI_APP_PASSWORD`, and its rights. Its settings are in `env.example`; the driver reads the `PG...` ones itself. The production image has everything it needs.

- **It can be repeated at any time.** To change the password, set the new one, run the step and restart the services.
- **If it fails,** the tables stay at the old version, or they are new and the login and its rights are as before. Run it again. A second step at the same time is refused.
- **With a new migration, stop the consumer and the web API first.** If a table is still in use, the step gives up after 10 seconds without a change. Without a new migration the backend can go on running.
- **The connection** is encrypted and the server's certificate checked (`verify-full`). For another machine nothing weaker is accepted. For a local server without TLS set `PGSSLMODE=disable`.

Its PostgreSQL tests make roles, which belong to the whole server. They use names of their own and need a superuser, as in CI; with `tankai_dev` they are skipped. To run them on a PC, use a throwaway server in a temporary folder:

```bash
initdb -D <folder> -U tankai_dev --auth=trust -E UTF8 --locale=C
# In <folder>/postgresql.conf: port = 55432, shared_preload_libraries = 'timescaledb',
# timescaledb.telemetry_level = 'off'
pg_ctl -D <folder> -l <folder>/start.log start
psql -h localhost -p 55432 -U tankai_dev postgres -c "CREATE ROLE tankapi_backend NOLOGIN"
```

### TimescaleDB (S-100)

Migration 0009 adds `reading_samples`, one row per reading of a time-known scan at the scan's time `t`. On PostgreSQL where TimescaleDB is available it runs `CREATE EXTENSION IF NOT EXISTS timescaledb` (the extension is trusted, so the database owner needs no superuser rights) and makes the table a hypertable with one-day chunks (6 hours since S-185) and a 90-day retention policy (until S-186); the `reading_minutes` continuous aggregate summarises each device, signal and minute over good samples only and is kept forever. On SQLite, or a PostgreSQL without TimescaleDB, the table stays plain and nothing is dropped (the migration logs a warning on PostgreSQL). Since migration 0014 (S-182) each sample is complete: it also holds the reading's age and the scan's boot ID, sequence and signal list version, has its own check constraints, and refers to no other table. Its primary key `(device_id, signal_id, t, sequence, boot_id, position)` also serves the reads. Since S-184 (migration 0015) it is the only copy: a reading is in `reading_samples` when its scan's time is known and in `untimed_readings`, the former `readings`, when it is not. `/readings` and `/latest` take their values from `reading_samples` (S-183), and `untimed_readings` gives only the count of untimed readings. Migration 0015 stops before changing anything if a reading with a known time has no equal sample; stop the ingest while it runs. `tankapi.sample_time` turns `t` into Unix seconds for both databases. Migration 0014 changes the table in place, so `reading_minutes` keeps its minutes; it rewrites every row and blocks the table meanwhile, and it stops before changing anything if a sample's reading was already trimmed. Since S-185 (migration 0016) both are compressed, grouped by device and signal: a policy looks every 15 minutes and compresses each slice of `reading_samples` 1 hour after it ends, and another looks once a day and compresses a slice of `reading_minutes` (10 days long) 7 days after it ends. Rows for a compressed slice are accepted and packed at a later run. If scans arrive for a slice at the moment it is packed, TimescaleDB may give up with "columnstore policy failure" and tries again at the next run; the scans are stored. Going back to 0015 unpacks every slice and needs the disk space for that. Migration 0017 (S-186) removes the 90-day policy, which did not look at the raw archive; the trim below replaces it. The tests set `timescaledb.telemetry_level` to `off` on each throwaway database; the server-wide setting is the administrator's. `tests/test_reading_samples.py` holds the TimescaleDB tests, run only on the server. The test data is dated November 2025, older than the 90 days, so the `engine` fixture pauses all policies on each throwaway database (`alter_job(..., scheduled => false)`) and waits until no policy run is in flight; a test that needs a policy runs its job itself (S-105). `tests/test_compress.py` tests with slices that are really compressed.

### Level over a period (S-217)

`GET /v1/tanks/{tank_id}/level/history?from=&to=&resolution=second|minute` computes level % and volume from the stored radar readings (`tankapi/level_history.py`), each with its quality and the configuration of its time. The minutes come from the TimescaleDB aggregate, so SQLite has none.

### The count for the daily limits (S-190)

`daily_scan_counts` (migration 0018) holds the number of scans per device and UTC day. `store_message` adds to it in the transaction that stores the scans, and `tankapi.limits` adds up the rows of a tank's or plant's devices instead of counting scans. Anything else that writes to `scan_records` must keep it up to date. Stop the ingest while the migration runs, and run `sql/backend-role-grants.sql` after it.

### The trim (S-186)

```bash
TANKAPI_TRIM_DATABASE_URL=<owner's URL> .venv/Scripts/python.exe -m tankapi.trim
```

It deletes for good, only what has an archive key, and runs as the owner of the tables, because `tankapi_backend` may not delete. Nothing runs it on a schedule yet.

| What | Deleted | Kept longer |
|---|---|---|
| Readings with a known time | After 90 days (`TANKAPI_TRIM_READINGS_DAYS`), on TimescaleDB in whole slices of 6 hours | Everything from the oldest scan on that is not archived; the trim logs an error with its device and time |
| Scans with a known time | After 30 days | Without an archive key, with an alarm event, and each device's newest one |
| Scans without a known time, with their readings | 90 days after the day they arrived | The same |
| A device's count of scans of a day (S-190) | After 30 days | |
| Minutes, gaps, alarm events | Never | |

- **The minutes.** TimescaleDB deletes a minute if it is refreshed after its readings were dropped. So the trim refuses a limit shorter than the refresh period of `reading_minutes`, and counts the 90 days back from the last successful refresh. **Never refresh `reading_minutes` by hand further back than the stored readings, and never lengthen its refresh period past them.** To keep readings for a shorter time, shorten the refresh period first.
- New scans wait while it drops readings. If it cannot start that within 10 seconds, it stops without a change and the next run tries again.
- A run that stopped half way is finished by the next one.
- If a scan stays without an archive key, because no archive was set when it came, the readings from its time on are never dropped until somebody deals with it.

### The queue consumer (S-114, S-191)

`python -m tankapi.consumer` takes the device messages from the SQS queue, up to ten at a time, and gives each to `ingest_message`. Its settings are in `env.example`; it does not start without the queue, its region, the database and a raw archive. No queue exists yet; the tests use a mocked one.

- A message is deleted from the queue only once it is stored. One that fails stays there, does not hold up the others, and ends in the dead-letter queue after a few tries.
- A refused message is kept in the raw archive under `refused/<device>/<YYYY>/<MM>/<DD>/`, byte for byte, because the device already has its confirmation. The log says why it was refused.
- While the database does not answer, nothing is fetched.
- On SIGTERM it finishes the batch in hand, deletes those messages and ends (S-198).

### The audit copy (S-117, S-198, S-215)

```bash
python -m tankapi.audit_copy
```

Run once a day, it copies the records of the last 7 finished UTC days to the write-once bucket, one file per day and table: `audit-<date>.jsonl` (our staff's requests), `audit-config-changes-<date>.jsonl` (settings, claims and limits) and `audit-alarm-acknowledgements-<date>.jsonl`. Its settings are in `env.example`. Nothing runs it on a schedule yet.

- A day on which it did not run is made up by the next run. A day that is copied already is only compared with the database.
- A new copy is read back. A copy that differs from the database means that a row was changed or removed (or that S3 did not keep what was sent): it is not written again, and the job fails for that day.
- If a day or table fails, the others are still copied, and the job ends with an error code.

### Database connections (S-198)

The login `tankapi_app` may have 20. `session.make_engine` gives each part its limit: 3 for a web container, 1 for the consumer and for the audit copy. Run uvicorn with one worker process per container; each process has its own 3. Endpoints get their session through `SessionDependency`, never through a `Depends` of their own, because the limit only counts for the one they share.

## Run the app

After the tests have created the venv, from `backend/`:

Windows (Git Bash):

```bash
.venv/Scripts/python.exe -m uvicorn tankapi.main:app --reload
```

Ubuntu:

```bash
.venv/bin/python -m uvicorn tankapi.main:app --reload
```

The token check (S-075) reads three environment settings, none of them written in the repository: `TANKAPI_AUTH_ISSUER` (the user pool's issuer URL), `TANKAPI_AUTH_CLIENT_ID` (its app client), and exactly one of `TANKAPI_AUTH_JWKS_FILE` (a local JWKS file) or `TANKAPI_AUTH_JWKS_URL` (the pool's JWKS, HTTPS only). Without them every `/v1` request gets 503; `/health` needs no token. A valid token must also name exactly one role in `cognito:groups` (`operator`, `maintenance`, `admin` or `service`) and, except for `service`, a customer in `custom:customer_id` (S-076) and a limit in `custom:access_limit` (S-221); otherwise the request gets 403.

The limit is `all` for the whole customer, or the numbers of the plants and tanks that an operator or a maintenance user may see: `plants:3,7`, `tanks:12` or `plants:3,7 tanks:12`. A plant brings all its tanks. An admin must have `all`. Whatever lies outside answers as another customer's would, and a device shows only its time on tanks inside the limit. The rule is in `tankapi.ownership` (`plants_seen_by`, `tanks_seen_by`), and `tests/test_access_limit.py` tries every `/v1` endpoint.

Then open <http://127.0.0.1:8000/health>, or <http://127.0.0.1:8000/docs> for the OpenAPI page. Uvicorn binds to `127.0.0.1` by default, so the app is not reachable from other machines.

The app must be installed (the tests do `pip install -e .`), because it reads its version from the package metadata.
