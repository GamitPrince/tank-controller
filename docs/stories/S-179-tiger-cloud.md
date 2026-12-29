# S-179: Prove the database on Tiger Cloud, with its size, speed and cost

- **Story ID:** S-179 (issue #383, label `story`)
- **Status:** approved by the tech lead on 29 Dec 2026, with all recommended answers. Done on the free service; see Results. Recovery and the IP allow list are not tested
- **Component:** backend (`backend/`), title scope `dashboard` (S-066 [Confirm] 1)
- **Phase check:** Phase 1, read-only for plant data. A database trial with simulator data. Nothing is sent to a device, no new signal, no dashboard change.
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/`, `.github/` and Terraform are not changed.
- **Who does what:** the tech lead does every account and console step and types every password. The agent connects afterwards without seeing one.

## Goal

Show that our database works on Tiger Cloud (managed TimescaleDB), measure how big and how fast it is, and calculate the cost, so that the tech lead can decide gate 3 of ADR-0007.

## Decisions already made

- **ADR-0007 decision 4:** Tiger Cloud on AWS; the fallback is Timestream for InfluxDB 3 plus managed PostgreSQL.
- **ADR-0007 decision 5:** raw archive forever, per-minute summaries forever, per-second readings 90 days.
- **ADR-0007 amendments, 26 Nov 2026:** trial and credits only; Scale is the production target; no paid plan before sizing and cost are reviewed.
- **S-098, S-104:** the backend's rights are those of the role `tankapi_backend`, set by `backend/sql/backend-role-grants.sql`.
- **S-100:** `reading_samples` is the hypertable, `reading_minutes` the per-minute summary.

## What we know before starting

Read on 29 Dec 2026. Numbers in brackets are the links at the end.

| Topic | Finding | Effect on this story |
|---|---|---|
| Trial | 30 days with 1,000 US dollars of credit, no card. Afterwards the credits expire and data may be removed unless a payment method is added [1] | The account already exists, so the 30 days may be running or over. Checked first |
| Free services | Two per account, but only in North Virginia (`us-east-1`) [1][2] | Not a stand-in for the trial: wrong region |
| Regions | Mumbai and Sydney are both offered; Hyderabad is not listed [2] | See [Confirm] 1 |
| Versions | New services default to PostgreSQL 18. TimescaleDB 2.31 since 26 Oct 2026 [3] | We test with 18 and 2.30.0, so the TimescaleDB version differs by one step |
| Admin login | `tsdbadmin` is not a superuser. It can create roles and grant rights [4] | Each of our steps has to be tried |
| Databases | **One per service**, called `tsdb`. Creating another is refused [5] | Our tests cannot make `tankai_test` there. See Test plan |
| TLS | `verify-full` works; the certificate comes from a public authority [6] | Used from the first connection |
| Encryption at rest | AES-256 with AWS KMS, always on [7] | Recorded, cannot be measured |
| Restricting access | A service takes **either** an IP allow list **or** a private network (VPC), not both [8] | Allow list now; private network is the production proposal |
| Backups | Automatic. Recovery to a point in time: 3 days on Performance, 14 on Scale. It makes a copy and leaves the original alone [1][9] | Tried once |
| Moving old data to cheap storage | Scale and Enterprise only [1] | Another reason for Scale |

### A cost risk we can already see

Every reading is stored twice: in `readings` and in `reading_samples`. Neither is compressed today.

| Step | Figure | Kind |
|---|---|---|
| Readings per device and day | 23 signals each second, about 2 million | calculated from the signal list |
| Size per device and day | about 0.5 GB with indexes | **rough estimate by hand, not measured** |
| 100 devices, 90 days | about 4.7 TB | calculated from the two rows above |

ADR-0007 estimated 370 to 860 US dollars a month for the **whole** cloud at 100 devices. At 4.7 TB the storage alone could be more than that. Two causes matter:

1. `reading_samples` has no compression policy.
2. `readings` is an ordinary table, so TimescaleDB cannot compress it at all.

`scan_records` and `reading_minutes` also grow forever. This story measures all of it. **It does not change the tables:** if the numbers confirm the risk, the fix is a story of its own and is part of the recommendation.

### Two speed risks

`scan_records` has no index on its time column. These read by time and may slow down as rows pile up:

- the daily limit check in `limits.py`, which runs twice for **every message** of a device that is assigned to a tank
- `GET /v1/devices/{device_id}/latest`, which the dashboard asks every 5 seconds

## Files to create or change

| File | Change |
|---|---|
| `docs/stories/S-179-tiger-cloud.md` | This spec, later with the results |
| `backend/bench/tiger_measure.py` (new) | Loads simulator batches through `ingest.py`, then reports sizes, insert rate and query times. Refuses a database that holds rows it did not make |
| `backend/bench/README.md` (new) | How to repeat the test; no host name, no password |
| `backend/tests/conftest.py` | A second, opt-in way to run the PostgreSQL tests, for a server with one database (see Test plan). The present way stays as it is |
| `backend/tests/test_bench.py` (new) | Tests for the measuring script's own logic, on SQLite |
| `backend/sql/backend-login.sql` (new) | Makes the backend's login, without a password |
| `backend/README.md` | Tiger Cloud: connecting, the login, running the tests |
| `docs/adr/ADR-0007-cloud-architecture.md` | An amendment with the measured result; the gate's status only in the tech lead's words |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | Status refresh; the row of S-177 becomes Done (#377, PR #382) |

Existing migrations are frozen and are not edited. If one fails on Tiger Cloud, work stops and the tech lead decides. If the pull request passes about 300 changed lines of code, it is split.

## Interfaces touched

None. No endpoint, no OpenAPI change, no migration.

## The work

### 1. Connection

- The host, port and login name go in a **service file** on the tech lead's PC, and the password in `pgpass.conf`. Our commands then say only `service=tiger`. No host name appears in a command, a log or the repository.
- `sslmode=verify-full`. The driver's Windows build may not find the system's certificates; then the public list from the Python package `certifi` is used. Checking is never switched off.
- One check that a wrong certificate list is refused.

### 2. Our schema

Each step is run as `tsdbadmin`, and the result is recorded as worked, worked with a change, or refused:

- all 12 migrations up, down and up again
- `CREATE EXTENSION IF NOT EXISTS timescaledb`, the hypertable, `reading_minutes`, its refresh policy and the 90-day retention policy
- the append-only triggers: UPDATE, DELETE and TRUNCATE refused
- creating `tankapi_backend` and running `backend-role-grants.sql`
- switching telemetry off for the database; if Tiger Cloud refuses, that is recorded

### 3. The backend's own login

| | |
|---|---|
| Name | `tankapi_app` |
| May | log in, and do exactly what `tankapi_backend` may do |
| May not | own a table, create a role or a database, run migrations, delete or truncate |
| Limits | a connection limit and a time limit per statement, both `[Confirm]` with the measured figures |
| Password | typed by the tech lead with `\password`; never in a file of ours |

Migrations and the 90-day trimming run as the table owner (`tsdbadmin`), not as this login. In production the password belongs in AWS Secrets Manager; that is a later story. The checks of `test_backend_role.py` are repeated while logged in as `tankapi_app`.

### 4. Measuring

All data comes from our simulator, with made-up device names.

| Question | How |
|---|---|
| Bytes per device and day | One device-hour through `ingest.py`. Then filled up to at least 7 device-days with copies that have new times and IDs. Sizes per table and per index, read from the database |
| With and without compression | The same data before and after compressing `reading_samples` and `reading_minutes` on the trial service only. Two sorts of values: the simulator's, and values with random noise, because calm data compresses better than real data |
| Compressing `readings` too | A copy in a throwaway hypertable, to see what a new design would save |
| Insert rate | Messages per second through `ingest.py`, from the PC, with 1, 4 and 16 connections. Network delay and the number of database calls per message are noted, because the PC is far away and a backend in the same region is not |
| Rate needed | 5 devices: 1 message per second. 100: 20. 1,000: 200 |
| Query times | `/latest`, the per-minute history (1 day and 31 days), one hour of readings, the alarm list and the daily limit check. Each 50 times, typical and slowest 5 percent, plus the database's own time without the network |
| Growth | The same queries again with 1, 7 and 90 days of scans for one device |

### 5. Cost

For 5, 100 and 1,000 devices, after 1 year and after 5 years, for Performance and Scale:

- **Compute:** the console shows the price per size for the chosen region. The public pages give only the starting price: 30 US dollars a month on Performance, 36 on Scale [10].
- **Storage:** a third-party page lists 0.177 US dollars per GiB and month on Performance and 0.212 on Scale, **and says the rate is five times higher while compression is off** [11]. That is not an official source. The rate, and what it is counted on, is taken from the console or an official page before any figure is used.
- Every figure is marked **measured**, **calculated** or **assumed**, and every price has its link or "console" and the date.
- A comparison with the estimates in ADR-0007.
- Not included: AWS costs, taxes and SIM plans.

### 6. Safety net

- **Recovery:** the tech lead makes one copy from an earlier point in time in the console, checks the price shown first, and deletes the copy afterwards. We check a row that was added after that point is absent.
- **Access:** an IP allow list with the tech lead's address only. A connection from another address must fail, for example from a phone hotspot.
- **Exit test:** `pg_dump` on the PC, restore into a new throwaway local database, compare row counts and checksums, and run the queries again. TimescaleDB is 2.31 there and 2.30.0 here, so a restore may be refused. Then the tech lead decides whether to update the local one.

## Acceptance criteria

1. The trial's end date, remaining credit, charges and stored payment methods were checked by the tech lead before a service was made. No payment method was added.
2. The region was chosen by the tech lead, and the reason is recorded.
3. The connection uses `verify-full`, and a wrong certificate list is refused.
4. Every schema step of section 2 has a recorded result.
5. `tankapi_app` can do what the backend needs and is refused everything else in section 3.
6. The PostgreSQL tests ran on Tiger Cloud. Every failure is explained, and none is hidden by a skip. The local and CI runs still pass unchanged at 80 percent or more.
7. Simulator batches went through `ingest.py`; the stored count matches the sent count, and sending them again adds nothing.
8. Bytes per device and day, insert rate and query times are in this document, with and without compression.
9. The cost table for 5, 100 and 1,000 devices over 1 and 5 years is in this document, with links and dates.
10. The recovery, the allow list and the exit test have recorded results.
11. The tech lead has a recommendation for gate 3. The gate's status is written only after they decide.
12. No password, host name, project ID or account detail is in the repository, the issue, the pull request or the chat.

## Test plan

**Local and CI:** `PYTHON=python bash scripts/ci/run-component.sh backend`, without and with `TANKAPI_TEST_DATABASE_URL`, as today.

**On Tiger Cloud:** the tests normally make and drop a database `tankai_test`, which is refused there. Proposed instead, for a **separate, empty service** used only for tests:

- A new variable, `TANKAPI_TEST_DEDICATED_DATABASE_URL`, switches this on. Setting both variables is an error.
- Before each test the fixture checks that the database holds no table of ours or of anyone else. If it does, the test fails and touches nothing.
- After each test it drops our own tables by name and their trigger functions, then checks that the database is empty again. (Changed while building: `alembic downgrade base` stops half way when a test has dropped a table itself.)
- It never drops a schema or a database.

The measurements use a second service, so that tests and measured data never meet. A trial may limit the number of services; then the tests run first and the same service is used for measuring.

## Results

### Local PostgreSQL, 29 Dec 2026 (measured)

PostgreSQL 18.6, TimescaleDB 2.30.0, on the development PC with 4 processor threads. Times are for this PC and will differ on Tiger Cloud; sizes should be close. One simulator device, 23 signals each second, with random noise of up to 20 stored units.

**Size of one device-day**

| Table | Rows | Today | Compressed |
|---|---|---|---|
| `readings` | 1,987,200 | 217 MB | cannot be compressed |
| `reading_samples` | 1,987,200 | 378 MB | 7.7 MB |
| `scan_records`, kept forever | 86,400 | 30 MB | cannot be compressed |
| `reading_minutes`, kept forever | 33,143 | 5.7 MB | 0.3 MB |
| **Total** | | **630 MB** | **255 MB** |

- The rough estimate above was 0.5 GB. The measured 0.63 GB is higher.
- Compressing the samples alone saves 60 percent. `readings` is then most of what is left.
- **One compressed table in place of both reading tables would need at most 0.9 bytes per reading, about 1.8 MB a day.** Simulator data is calmer than a real plant, so real data will need more.

**Speed, one device, typical time in milliseconds**

| Question | 1 day of scans | 7 days | 90 days | 90 days with an index |
|---|---|---|---|---|
| `/latest` | 93 | 275 | 2,038 | 41 |
| Daily limit check | 13 | 109 | 842 | 7 |
| Storing one message | 89 | not measured | **3,282** | 87 |
| Minutes, 1 day | 22 | 38 | 35 | 47 |
| Readings, 1 hour | 241 | 341 | 597 | 424 |
| Alarms, 1 day | 3 | 3 | 3 | 3 |

- 1 and 7 days: 50 runs each. 90 days: 10 runs each. Storing: 721 messages on an empty table, 20 at 90 days, 40 with the index. The test suite ran at the same time during the 7 and 90 day runs, so those are somewhat too high.
- **This is a real fault, on any database.** A device sends a message every 5 seconds. After 90 days each takes over 3 seconds to store, so one worker cannot keep up with two devices. The cause is the missing index on the time of `scan_records`.
- The index on `(device_id, unix_time_s)` took 9 seconds to build and needs 32 bytes per scan.

**Insert rate:** about 11 messages a second for one Python process, whether with 1, 4 or 16 connections. Four processes together reached 36. So our Python code is the limit, not the database. Each message makes 39 database calls, which will cost much more over a slow network.

### Tiger Cloud, 29 Dec 2026

**The trial is over** (tech lead, 29 Dec 2026), so no service could be made in Mumbai. The tech lead chose the **free service** and to ask Tiger for a quote later. The free service has 1 GiB and shared processors and runs in North Virginia only [12]. So the speed in Mumbai is not measured, and prices are still partly assumed.

**What works (measured)**

| Step | Result |
|---|---|
| Versions | PostgreSQL 18.7, TimescaleDB **2.32.3** (we test with 18.6 and 2.30.0) |
| `verify-full` | Works with the `certifi` list, TLS 1.3. The driver's own `sslrootcert=system` fails on Windows. A wrong list is refused |
| Second database | Refused, as documented |
| All 12 migrations up, down, up | Work unchanged. The models match |
| Hypertable, minutes, both policies | Work unchanged |
| Append-only triggers | UPDATE, DELETE and TRUNCATE refused, shown by the tests |
| `backend-login.sql`, `backend-role-grants.sql` | Work unchanged |
| Telemetry off | Allowed for the database |
| Ingest | 9 devices, 20 messages each, 864 records. All stored; sending them again added nothing |
| PostgreSQL tests | All 245 ran: 244 passed, 1 failed. It compares the list of tables and views, and Tiger Cloud adds four views of its own extensions. The test now ignores such views unless our role was given rights on them. Repeated there: passed |
| `tankapi_app` logged in with its own password | Stores messages and answers all the measured questions through the backend's code. Refused: delete, truncate, update of scans and audit entries, drop, disabling a trigger, creating a table, role or database, adding a customer, reading `alembic_version` |
| Exit test: whole dump into our local database | **Failed.** Three reasons: our local TimescaleDB is older (2.30.0), the dump contains parts that only Tiger Cloud has, and the restore needs a superuser |
| Exit test: our tables one by one | **Works.** One device-hour, 8 tables, 173,722 rows copied into a local database made by our own migrations. Row counts and checksums are the same, and the minutes calculated there again are the same. The other tables were empty and not copied |
| Recovery, IP allow list | **Not tested.** To do on the paid service, before real data is stored there |

**Size, half a device-day (measured).** 12 hours: one hour copied in bulk, with rows checked to be the same as the ones ingest stores, and 11 copies with random noise.

| Bytes per row, indexes included | Tiger Cloud | Local |
|---|---|---|
| `readings` | 109 | 109 |
| `reading_samples` | 191 | 190 |
| `reading_samples`, compressed | 4.1 | 3.9 |
| `scan_records` | 347 | 345 |
| One compressed table in place of both | 0.98 | 0.92 |

The sizes agree, so the local figures can be used for the cost.

**Speed (measured from the development PC, about 250 ms away from the server and back)**

| Question | From the PC | The database's own part |
|---|---|---|
| `/latest` | 2,866 ms | 15 ms |
| Minutes, 1 day | 1,310 ms | 2 ms, compressed 6 ms |
| Readings, 1 hour | 3,392 ms | 27 ms |
| Alarms, 1 day | 776 ms | 1 ms |
| Daily limit check | 522 ms | 8 ms |
| Storing one message | 10,900 ms | not measured apart |

- Nearly all of the time is the distance: storing one message takes about 43 trips. Eight devices at once were as fast as one.
- **So the backend must run in the same region as the database.** At 1 ms a trip the same message would lose about 43 ms (calculated).

### Cost (calculated)

**The price of storage is not clear.** Tiger's plan prices are 0.177 (Performance) and 0.212 (Scale) US dollars per GiB and month in one reading, but these seem to assume that data shrinks five times. The rate per GiB really stored would then be five times higher, 1.06 on Scale [11]. Tiger's own page only says that storage is "metered on your average GiB stored" [10]. Both are shown; only the quote can settle it.

| Kind | What |
|---|---|
| Measured | bytes per row; rows per device and day |
| Assumed | processors: half for 5 devices, 2 for 100, 8 for 1,000. Prices from [11] for North Virginia: 36, 353 and 1,413 US dollars a month. **Mumbai will differ** |
| Assumed for the new design | real data compresses five times worse than the simulator's, one day stays uncompressed, scans are kept 90 days |
| Not included | copies for high availability (each costs as much again), taxes, everything on AWS |

US dollars a month on Scale at the end of the year, storage price low to high:

| Devices | Tables as today | Samples and minutes compressed | New design: one compressed table |
|---|---|---|---|
| 5, year 1 | 102 to 365 | 68 to 196 | 41 to 62 |
| 5, year 5 | 153 to 622 | 116 to 435 | 44 to 77 |
| 100, year 1 | 1,668 to 6,926 | 992 to 3,548 | **456 to 866** |
| 100, year 5 | 2,697 to 12,071 | 1,949 to 8,334 | 519 to 1,182 |
| 1,000, year 1 | 14,559 to 67,141 | 7,804 to 33,367 | 2,440 to 6,546 |
| 1,000, year 5 | 24,850 to 118,596 | 17,374 to 81,218 | 3,071 to 9,705 |

- Performance costs about a sixth less, but it has no cheap storage for old data, 3 days of recovery instead of 14, and at most 8 processors.
- At 1,000 devices, today's tables would pass the 64 TB limit of one Scale service in year 1 or 2.
- ADR-0007 estimated 370 to 860 US dollars a month for the **whole** cloud at 100 devices, and 1,900 to 5,300 at 1,000. Today's tables miss that by far. The new design's database alone comes near it, so the ADR's total is too low in any case.

### Recommendation for gate 3

Tiger Cloud suits us technically: everything we need worked without a change. **Our tables are the problem, not the service.** Recommended before any paid plan:

1. **Add the missing index** on `scan_records` (device and time). Small, and needed on any database.
2. **Store readings once**, in one compressed table. This decides the cost, and is far easier before there is real data.
3. **Get the quote** for Scale in Mumbai, with the storage rate in writing.
4. Repeat the speed test in the real region, from a machine in that region.

**Good to know**

- `tankapi_app` can switch off its own time limit of 30 seconds. The limit guards against accidents only.
- It can also read Tiger Cloud's views `pg_stat_statements` and `pg_stat_statements_info`. It did not see the text of any other login's queries.
- To leave Tiger Cloud, copy our tables one by one. Do not count on a whole dump.

The status of gate 3 is the tech lead's decision and is not recorded here yet.

## Out of scope

- Any paid plan, upgrade or payment method
- Anything on AWS, and applying Terraform
- Changing the tables, adding compression policies or indexes to our migrations (follow-up, if the numbers call for it)
- Private network, high availability copies, moving old data to cheap storage: described and priced, not built
- The live and test environments, and Secrets Manager
- Real customer data

Noticed, and left for the later cloud stories:

- the production image has no PostgreSQL driver (`backend/requirements.txt`)
- `consumer.py` has Sydney written into the code

## Open questions [Confirm]

All answered as recommended by the tech lead on 29 Dec 2026.

1. **Region: Mumbai (`ap-south-1`).** The tech lead confirmed that the data may be kept in any region, so there is no residency limit. Mumbai is taken as recommended: ADR-0007 already proposes it. Still to check in AWS's own region list: IoT Core, SQS, S3, ECS with Fargate, Cognito and Secrets Manager.
2. **If the trial is over.** Recommended: stop and tell the tech lead. A free service in North Virginia could still prove the schema with simulator data, but not the region, speed or price.
3. **Plan for the trial service.** Recommended: Scale, if the trial allows it, because it is the production target.
4. **Two services** (tests and measuring), as in the test plan. Recommended, on the smallest size first; a bigger size only for the insert test, after checking the credit.
5. **Name `tankapi_app`** for the backend's login. Recommended.
6. **IP allow list with the tech lead's address.** Recommended. If the address changes, the list has to be changed too.
7. **Ending.** Recommended: after the results are recorded and a dump is kept on the tech lead's PC, the tech lead deletes the services before the trial ends.

## PR checklist notes

Branch `feature/S-179-tiger-cloud`. Title for example `feat(dashboard): prove the database on Tiger Cloud (S-179)`, with `Closes #383`. No `safety` label. No merge and no auto-merge by the agent.

## Sources

All read on 29 Dec 2026. Only [11] is not official.

1. Plans, trial, features: <https://www.tigerdata.com/docs/deploy/tiger-cloud/tiger-cloud-aws/pricing-and-account-management>
2. Regions: <https://www.tigerdata.com/docs/learn/tiger-cloud/regions>
3. Release news: <https://www.tigerdata.com/docs/get-started/news/new>
4. Admin login and roles: <https://www.tigerdata.com/docs/deploy/tiger-cloud/tiger-cloud-aws/security/read-only-role>
5. One database per service: <https://www.tigerdata.com/docs/deploy/tiger-cloud/troubleshoot>
6. Certificate checking: <https://www.tigerdata.com/docs/use-timescale/latest/security/strict-ssl>
7. Security overview: <https://www.tigerdata.com/docs/use-timescale/latest/security/overview>
8. IP allow list: <https://www.tigerdata.com/docs/use-timescale/latest/security/ip-allow-list>
9. Backup and recovery: <https://www.tigerdata.com/docs/deploy/tiger-cloud/tiger-cloud-aws/high-availability/backup-restore>
10. Prices: <https://www.tigerdata.com/pricing>
11. Third-party price list: <https://www.usagepricing.com/blueprint/timescale>
12. Free service: <https://www.tigerdata.com/docs/deploy/tiger-cloud/tiger-cloud-aws/service-management>
