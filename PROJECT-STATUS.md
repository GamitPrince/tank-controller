# Tank-AI Phase 1 Project Status

**Last updated:** 2027-01-02, by S-213.
**Status:** Phase 1 code is built and tested locally; nothing is deployed. The uplink changed on 23 Dec 2026: the ESP32 is dropped from Phase 1 and the FRDM publishes over its own Ethernet port (S-161, amending ADR-0004 and ADR-0005). **The FRDM has sent its records to AWS IoT Core on the bench and lost none in the outage tests (S-177). Of its real inputs the application reads the 15 contacts (S-170)**, checked with ground wires and not yet with 24 V, **and the six PT100s (S-172)**, checked with one sensor on each chip select in turn and not yet with six at once. The driver for the two 4-20 mA inputs, through an AD4111, is written and tested with a simulated chip only (S-175). There is no real one yet, so both levels are recorded as `fault`.

Where the FRDM's own uplink stands:

| Part | State |
|---|---|
| Ethernet, DHCP, SNTP clock | Done, bench-proven on the real board (S-159). Comes back by itself after a cable is reconnected (S-168). The address comes within a second after the link at every start (S-173) |
| MQTT publisher logic | Done (S-162), used by the application since S-169 |
| Device key and certificate request | Bench-checked on the real board (S-163). Stored encrypted with a key that only the chip itself can make, so a flash copy does not give it away (S-174). A site unit also needs signed boot and a locked debug port |
| Loading the device and CA certificates | Bench-checked on the real board (S-166) |
| MQTT over TLS connection | Bench-checked on the real board against a test broker (S-164) |
| Sending the flash log from the application | Bench-checked on the real board: a broker outage, an unplugged cable and a reset lost no record (S-169) |
| Run against AWS IoT Core | Bench-checked on the real board with the tech lead's free trial account: over 15 hours on one connection, an unplugged cable, a deactivated certificate and a reset lost no record (S-177). Its certificate was registered by hand. Registering our own CA is still to be done |

This file is a short folder-level summary, refreshed as part of every story's Definition of Done (AGENTS.md section 8). The per-story status is the table in [`docs/stories/README.md`](docs/stories/README.md), which is the source of truth when the two disagree; the standing rules and the full state are in [`AGENTS.md`](AGENTS.md).

---

## 1. Folder-by-folder, local state only

| Folder | State |
|---|---|
| `firmware/` | Every Phase 1 plant signal is read (level switches, alarm/trip contacts, six PT100s, equipment status, radar/pressure 4-20 mA), with the flash log, CBOR encoding, framed UART link and uplink thread built and tested. The EE delivered the pin mapping on 2026-12-08 and S-131 built the real FRDM-MCXN947 board overlay, bench-tested on the real board: all 16 digital inputs and all 6 PT100s read and verified, no write path to the hardwired safety chain (test record filed privately by the EE). Health signals and the watchdog supervisor (S-123) are proven on `native_sim` only; the real silicon watchdog and its safe-state reset are not wired. Since S-158 the application reports what it brings up, what it produces and what the link confirms, at level INF. **Since S-159 the FRDM also has Ethernet and a working SNTP clock, bench-proven on real hardware** — link up, DHCP address and clock set with a cable at boot, scanning unaffected with no cable. Since S-168 it also comes back by itself after a live cable reconnect. **Since S-161 (23 Dec 2026): the ESP32 is dropped from Phase 1**, so the FRDM publishes over this Ethernet link itself: the publisher logic (S-162), the device's own key, stored well enough for bench units only (S-163), its certificates (S-166), the MQTT and TLS connection (S-164) and sending the flash log over it (S-169). **Since S-170 the application reads the 15 contacts from their pins, since S-172 the six PT100s through their converters, and since S-175 the two 4-20 mA inputs through an AD4111, tried only with a simulated one.** Since S-171 a safety or alarm contact that flickers reads as alarm. The FRDM-to-ESP32 UART uplink thread stays in the code, unused. |
| `esp32/` | **Dropped from Phase 1 communications (S-161, 23 Dec 2026); code kept in the repo dormant, not deleted.** The link library, batch-publisher logic and the ESP-IDF glue (S-121: Wi-Fi/4G failover, MQTT TLS client, provisioning) are written and host-tested with Unity. S-147 proved the board on a real network with Espressif's example firmware (Wi-Fi join, mutual-TLS MQTT to AWS IoT Core, broker-acknowledged QoS 1 publish). S-148 added our own application in `esp32/app/`: an ESP-IDF project for esp32s3 that registers the components, loads provisioning from NVS, brings up Wi-Fi and MQTT TLS, and drives the S-064 flow (UART batch in, one QoS 1 publish, DELIVERED after PUBACK). S-155 fixed three defects in the NVS provisioning script, and S-156 corrected its CSV columns to `type=file, encoding=string`. S-156 ran the end-to-end bench on the real boards: the ESP32 provisioned from NVS, joined Wi-Fi and opened MQTT-TLS, once the Root CA was changed to AmazonRootCA1 to match the RSA device certificate, but no record ever reached it over the link. This whole path is now history: the FRDM runs its own MQTT/TLS client directly (ADR-0004, ADR-0005 amendments, S-161), and the ESP32-S3+A7672S module stays in the hardware BOM unused, for a possible future phase. Host tests and the 80% gate unchanged (93.4% lines). |
| `backend/` | FastAPI app, CBOR decode, ingest, readings, ownership, auth, audit trail, level/alarm/threshold logic, per-minute aggregates, change log of settings, claims and limits (S-209), device claim flow, per-plant/per-tank limits, raw archive: all built and pytest-tested. SQLite in CI plus an opt-in local PostgreSQL + TimescaleDB, and since S-112 a real `timescale/timescaledb:2.30.0-pg18` service in GitHub CI as well. **No deployed database, no real queue, no real S3 bucket.** Since S-197 the image prepares a database by itself with `python -m tankapi.migrate`: tables, the backend's own login and its rights. The step has run on local PostgreSQL only, and never from inside the image. Since S-198 the audit copy is a job of its own, and all containers together stay below the database's connection limit. The database was proven on Tiger Cloud's free service (S-179). |
| `simulator/` | Produces every Phase 1 signal, with fault injection, outage replay and batch messages; tested on the host. |
| `dashboard/` | TypeScript/React SPA: scaffold, layout, one-screen overview with tank mimic, colour design, and since S-137/S-138 a real HTTP client wired to the local backend (`VITE_API_MODE=http`). **The sign-in is not in use yet:** it is planned in five steps ([S-204](docs/stories/S-204-login-page.md)), and two are built: the settings beside the page with a token that can change, and the login itself without screens ([S-207](docs/stories/S-207-login-session.md), [S-210](docs/stories/S-210-login-state.md)). Of the third, the gate around all pages and the screen for email and password are built ([S-212](docs/stories/S-212-sign-in-screens.md)). All of it is tried against a simulated Cognito only. Runs on a developer machine against the local backend only — **not deployed anywhere**: no AWS storage, no CDN, no public URL. |
| `hardware/` | Bill of materials and wiring notes only. The pin mapping has been delivered and used (S-131); schematics and hardware test records stay private, never in this repo. |
| `interfaces/` | CBOR record schema and versioned signal list, current with the firmware, backend and dashboard. |
| `docs/` | ADR-0003 to 0009 merged and amended; ADR-0004 and ADR-0005 gained a further Amendments (23 Dec 2026, S-161) section each, dropping the ESP32 from Phase 1 and moving the device key/certificate to the FRDM. ADR-0001 is still Proposed; **ADR-0002 (hardware) is still unwritten and is the EE's**, even though the pin mapping it will record has been delivered. Every Phase 1 story has a spec in `docs/stories/`. |
| `infrastructure/` | Terraform files for the way from a device to the queue (own CA, registration at the first connection, device policy, topic rule, queues; S-193) and for the write-once buckets of the raw archive and the audit copy (S-194), for the user login with its Lambda trigger (S-199, S-206), for the backend's network with its private load balancer (S-200), for its database safes, logs and roles (S-201), for its five containers (S-202), for its services and daily jobs (S-205), and for the dashboard's page with CloudFront and its security headers (S-208, S-211), checked in CI since S-192 without an AWS account, **never applied**. `bootstrap-state.sh` sets a budget alert before anything else in a new account (S-196). All six steps of the backend on AWS are written ([S-196](docs/stories/S-196-backend-on-aws.md)), and no container has ever started there. No Terraform state and no deployed resource. |
| `scripts/` & `.github/` | CI jobs for firmware, simulator, backend, esp32 and dashboard, each with an 80% line-coverage gate, a check of the Terraform files (S-192), plus `pr-policy`, `interfaces-review` and a backend Docker build that pushes to GitHub Container Registry (not AWS). `terraform.yml`, which never ran, was removed in S-192. |

---

## 2. Repository and release state

Read from GitHub on 2026-12-23, after PR #349 merged:

- **No issue was open before S-165's own; every other issue is closed.** Four were closed as *not planned*: #77 (S-037), #255 (S-125), #257 (S-126) and #274 (S-134).
- Merged 9–10 Dec: S-147 (#310), S-148 (#312), S-149's spec (#314), S-150 (#316), S-151 (#318), S-152 (#320). Merged 11 Dec: S-153 (#323), S-154 (#325), S-149's pre-bench verification (#326), S-155 (#329). Merged 12 Dec: S-156 (#331), S-157 (#333). Since then: S-158 (#335), S-160 (#343), S-159 (#345), S-161 (#347), S-162 (#349). S-163 and S-164 are the numbers the S-162 spec proposes for the next two uplink stories, so S-165 was taken for this refresh.
- **`develop` is 161 commits ahead of `main`, and the repository has no tags at all.** Nothing has been released and Phase 1 has never been cut to `main`. Whether to tag a `v0.1.0` is the tech lead's decision, not scheduled.
- **The story numbering collided once.** The provisioning fix was written as S-151, which the FRDM watchdog story already held, and became S-155 (#328, PR #329); S-157 renamed its spec file to match. Take the next free number from `gh issue list --state all`, never by guessing.
- **Milestones are barely used:** Sprint 1 holds 31 closed issues and Sprint 4 holds 4; Sprint 2 and Sprint 3 are empty, though roughly a hundred stories passed through in between. Milestone hygiene has not been kept up.
- cbor2 is pinned at 6.3.0 in the simulator and the backend, with a `<7` ceiling (S-178). The tech lead decided on 29 Dec 2026 to upgrade in Phase 1 because of security holes in 5.9.0, which replaces the deferral recorded in S-142.

---

## 3. What is genuinely blocking a real deployment

1. **One of ADR-0007's three gates is open** (S-176, S-177, S-179), so there is no test or production environment on AWS, only the tech lead's free trial account:

   | Gate | State on 29 Dec 2026 |
   |---|---|
   | 1. Customers agree to the hosting | **Passed.** They agree to the proposed setup |
   | 2. Free IoT Core test | **Passed.** The FRDM sent its records to IoT Core and lost none in the outage tests, for 0.03 US dollars of free credits (S-177) |
   | 3. Tiger Cloud | **Open, for the tech lead to decide.** Proven on the free service and measured; the trial is over. Measured again with the new tables: 431 to 744 US dollars a month calculated for 100 devices after a year (S-187). The quote for Scale in Mumbai is still to come |

   Agents never open cloud accounts. Until gate 3 passes, the Cognito pool, IoT Core rule, SQS queue, Terraform `apply` and the S3 buckets the audit copy and raw archive target stay code and local/mocked tests only (S-113 to S-117, S-124).
2. **The EE's remaining hardware work:** ADR-0002 is unwritten.
3. **Whether the pilot site provides Ethernet at the panel is not confirmed.** Without it Phase 1 has no path to the cloud.
4. **Nothing runs the trim yet.** Old readings and scans are deleted only once the raw archive holds them, by `tankapi/trim.py` (S-186, migration 0017). It has to be put on a schedule with the deployment; until it runs, the database only grows. All 6 steps of S-181 are built and measured: each reading is stored once, not twice (S-184), and TimescaleDB compresses the readings and the minutes (S-185). A device needs 38 MB a day instead of 630 (S-187). The other fault S-179 found, no index on the time of `scan_records`, is fixed by migration 0013 (S-180).
5. **The dashboard is not deployed** while gate 3 is open. Its hosting is planned and approved ([S-208](docs/stories/S-208-dashboard-hosting.md)), and the page is written as Terraform files. It also needs a domain, which the tech lead buys after gate 3.

---

## 4. Known defects and alerts

Not fixed; each needs scheduling by the tech lead.

| Item | Detail |
|---|---|
| Broken workflow | **Fixed by S-144** (PR #305). `.github/workflows/audit-bucket-setup.yml`, added with S-117, held only comments � a manual AWS CLI runbook with no `on:`, `jobs:` or `name:` key � so GitHub started it on every push to `develop` and failed it each time. The runbook moved to `infrastructure/audit-bucket-setup.md` and no workflow replaced it. Nothing in it has been run and no AWS account exists. |
| All npm vulnerabilities | **Fully cleared by S-145 and S-146**: S-145 cleared the `@vitest/mocker` path-traversal (medium); S-146 upgraded `eslint` to 9.39.5 and `@typescript-eslint/*` to 8.75.0, clearing 11 vulnerabilities (5 moderate glob ReDoS, 6 high minimatch ReDoS). All devDependencies; `npm audit` shows zero vulnerabilities. |
| Stale remote branches | Six survived their squash-merges: `feature/S-081-refresh-agents-md`, `feature/S-082-backend-level-volume`, `feature/S-125-main-tank-screen`, `feature/S-126-colour-code-with-text`, `feature/S-131-board-overlay`, `feature/S-134-upgrade-cbor2` (the last from closed PR #279). Harmless, but branch auto-delete is not catching everything. |
| FRDM Ethernet: live reconnect not detected | **Fixed by S-168** with Zephyr's own patch, carried in `firmware/patches/`. A board build stops if the Zephyr it uses lacks the patch. |
| FRDM Ethernet: first message stuck at startup | **Fixed by S-173** with our own one-line patch, because Zephyr has no fix yet. The driver switched the transmitter off and on again too fast for the hardware. Remove the patch once Zephyr has its own fix. |
| FRDM crypto: two threads at once crash the board | **Open, found in S-174; the application does not do this.** The lock in NXP's crypto driver does nothing in Zephyr 4.5.0. Only one thread at a time may use PSA crypto or TLS. Look at it again before a second thread needs them. |
| FRDM contacts: a flickering alarm can read as healthy | **Fixed by S-171.** A safety or alarm contact that flickers, like a loose terminal, now reads as alarm until it has been closed for 2 s without a break. An alarm shorter than a second, which could be missing from the records, is now in at least one. |
| Backend: one impossible scan time lost its whole message | **Fixed by S-189.** A scan time after the year 9998 is kept as "not known", so the other scans of the message are stored. |
| Backend: one message that fails delays its neighbours | **Fixed by S-191.** Each message from the queue succeeds or fails alone, and a number too large for the database refuses its message. A refused message is kept in the raw archive; before, it was only logged. |
| Backend: not ready to run on AWS | **Partly fixed, found in S-196.** The image can prepare a database since S-197. Since S-198 the audit copy makes up for missed days, all containers stay below the database's connection limit, and the consumer stops cleanly. Still open: with several queue consumers, alarms can be missing from the history, so there is one for now. Since S-205 all six steps of [S-196](docs/stories/S-196-backend-on-aws.md) are built as code. Whether the containers start and stay up shows only in a real account. |
| Login: users could change their own customer | **Fixed by S-199 in the Terraform files and in S-113's command.** A pool made with the old command still has the fault; if the one of S-113 still exists in the trial account, delete it or give no real user access. |
| Login: 3 minutes for each step | **Fixed by S-206 in the Terraform files, found in S-204.** Cognito's default is too short to set up an authenticator app. Now 15 minutes, a refresh token of 12 hours instead of 30 days, and a new refresh token at each renewal. Whether Cognito behaves so shows only in a real account. |
| Dashboard: `npm audit` reports `parse5` | **Open, found in S-207.** It belongs to `jsdom`, which only our tests use, and is not delivered. The fix needs the next major version of `jsdom`. |
| Dashboard: the overview goes blank | **Open, found in S-212.** If a device has no reading yet for one of its signals, the backend leaves the signal out, and the tank picture makes the whole page disappear. |
| Dashboard: a user's own tanks | **Partly fixed by S-213, found in S-204.** The backend now lists the plants and tanks that a user may see (`GET /v1/plants`). The dashboard does not use the list yet and still shows one configured tank. Needed before a second customer. |
| Logins are not in the audit trail | **Open, found in S-204.** ADR-0008 decision 4 wants logins and failed logins recorded, but they go straight to Cognito. Needed before live. |
| Backend: claims and limits fail with the backend's own login | **Fixed by S-203.** The login may now save a device claim and the limits of a plant or tank, and nothing more. The fix also closes two gaps in the same code: a claim could take a device from another customer, and an operator could change limits. The two gaps it left are closed by S-209 (migration 0019): claims, moves and limits are recorded with the values before and after, and a claim beyond the device limit is refused. |
| The daily audit copy is not complete | **Open, found in S-209.** ADR-0008 decision 4 wants each day's audit records in the write-once copy. It holds only the requests of our own staff, not the changes of settings, claims and limits (`config_changes`) nor the alarm acknowledgements. Needed before live. |
| Terraform files cannot be used | **Fixed by S-192 to S-194:** they pass Terraform's checks, also in CI, and cover the way from a device to the queue, the raw archive and the audit copy. The procedure for making the CA is written (S-195, [`docs/certificate-authority.md`](docs/certificate-authority.md)); the CA itself is not made yet. Never applied, so the first connection, the topic rule and the locks of the buckets have not met the real AWS. |
| Backend: the daily limit check is slow in a large plant | **Fixed by S-190** (migration 0018). The backend keeps a running count per device and day instead of counting the whole plant's scans for every message. |
| FRDM 4-20 mA inputs: no real AD4111 tried | **Open (S-175), planned for the end:** after the backend is complete, AWS included (tech lead, 28 Dec 2026). The driver has only met a simulated chip. On the real board without one, both levels are `fault` and the PT100, contacts and scans work as before. Needed: an AD4111 board, the EE's word on the chip select (D6 proposed), the inputs and their protection, then the bench test in `firmware/bench/README.md` section 10. |

---

## 5. Order of work

There is no approved order beyond the story in hand (AGENTS.md section 10); the tech lead chooses each one. Do not infer a roadmap or a completion percentage from this file — read `docs/stories/README.md` for what has actually merged.

The FRDM's uplink is complete on the bench (S-162 to S-169), and the application reads the 15 contacts (S-170, S-171) and the six PT100s (S-172) and has the driver for the two 4-20 mA inputs (S-175). Candidates, none ordered: signed boot and the debug lock (ADR-0005 decision 8), needed before any site unit; watchdog proof on real hardware (S-151); the dashboard's deployment; and CHORE-03. ADR-0007's gates 1 and 2 are passed; gate 3 (Tiger Cloud) is measured and waits for the quote and the tech lead's decision (S-179, S-187). Storing each reading once and compressed (S-181) is built and measured, S-182 to S-187. ADR-0002 waits on the EE.
