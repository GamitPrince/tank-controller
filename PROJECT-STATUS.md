# Tank-AI Phase 1 Project Status

**Last updated:** 2026-12-11, S-149. The FRDM→ESP32→IoT Core end-to-end story has its bench procedure, per-criterion status table and results template, and everything provable without hardware or a cloud account was run: the whole `firmware/app` builds and links for `frdm_mcxn947/mcxn947/cpu0` with both chosen nodes and every sensor node resolving, `native_sim` stays green, and the ESP32 host suites pass at 93.4%. **The bench run itself is still blocked:** `esp32/app/provision.py` (S-150) does not match the firmware's NVS keys or `env.example`'s `.env` keys and escapes PEM newlines, so the board still reports "not provisioned" — fixing it is its own story. Earlier: S-154 fixed the FRDM sensor overlay (bench-checked 2026-12-11), S-153 added the link UART and flash-log chosen nodes; S-148 and S-150 merged; S-151 and S-152 specced.
**Status:** Phase 1 code is built and tested locally, story by story. No real AWS account exists, nothing is deployed, and nothing has ever been released. The EE's remaining hardware work and ADR-0007's three cloud gates are the outstanding blockers.

This file is a short folder-level summary, refreshed as part of every story's Definition of Done (AGENTS.md section 8). The per-story status is the table in [`docs/stories/README.md`](docs/stories/README.md), which is the source of truth when the two disagree; the standing rules and the full state are in [`AGENTS.md`](AGENTS.md).

---

## 1. Folder-by-folder, local state only

| Folder | State |
|---|---|
| `firmware/` | Every Phase 1 plant signal is read (level switches, alarm/trip contacts, six PT100s, equipment status, radar/pressure 4-20 mA), with the flash log, CBOR encoding, framed UART link and uplink thread built and tested. S-131 built an FRDM board overlay, but S-153 found it was never applied to the real target and did not parse. S-154 rewrote it onto real mcxn947 labels and fresh pins (three pins were shared by two inputs each). A separate test application checked all pins on the real board on 2026-12-11: all 15 digital-input pins work, the SPI bus works with all 6 CS pins verified, and the ADC pins respond. PT100 open-lead fault detection verified. No firmware code reads the inputs on the real board yet (driver glue is a later story). Clock synchronisation, health signals and the watchdog supervisor (S-122, S-123) are proven on `native_sim` only; the real silicon watchdog and its safe-state reset are not wired. S-151 specced the real-hardware proof and is **blocked**: the watchdog-reset proof needs unwritten safety-path code (a `wdog` overlay node + `SYS_REBOOT_WARM` + safe-state idle) gated on the tech lead and EE, and SNTP has no network path on the FRDM; only the boot-relative clock and heartbeat/uptime run on the real board. S-153 added the FRDM→ESP32 link UART and flash-log chosen nodes to the board overlay (verified in isolation) and renamed it to the qualified-target filename, and S-154 fixed the sensor overlay, so the whole app now builds and links for the real board. |
| `esp32/` | The link library, batch-publisher logic and the ESP-IDF glue (S-121: Wi-Fi/4G failover, MQTT TLS client, provisioning) are written and host-tested with Unity. S-147 proved the board on a real network with Espressif's example firmware run outside the repo (Wi-Fi join, mutual-TLS MQTT to AWS IoT Core, broker-acknowledged QoS 1 publish). S-148 added our own application in `esp32/app/`: an ESP-IDF project for esp32s3 that registers the components, loads provisioning from NVS, brings up Wi-Fi and MQTT TLS, and drives the S-064 flow (UART batch in, one QoS 1 publish, DELIVERED only after the broker PUBACK). The ESP-IDF wrappers stay behind `TANK_IOT_ESPIDF`, so the host tests and the 80% gate are unchanged (93.4% lines). **Built for esp32s3, but the full FRDM-to-ESP32 batch has not yet been run end to end on the boards**, and 4G failover and the invalid-certificate rejection case remain deferred (no antenna or SIM). S-150 added `esp32/app/provision.py` to write the NVS provisioning, and S-149 found it does not work as merged: it reads `.env` keys `env.example` does not define, writes NVS keys `wifi_password`/`mqtt_broker_url` where the firmware reads `wifi_pass`/`mqtt_uri`, and escapes PEM newlines as literal `
`, so the board still reports "not provisioned". **That keeps the end-to-end bench run blocked**; fixing the script is its own story and needs no hardware. |
| `backend/` | FastAPI app, CBOR decode, ingest, readings, ownership, auth, audit trail, level/alarm/threshold logic, per-minute aggregates, settings change log, device claim flow, per-plant/per-tank limits, raw archive and retention trimming: all built and pytest-tested. SQLite in CI plus an opt-in local PostgreSQL + TimescaleDB, and since S-112 a real `timescale/timescaledb:2.30.0-pg18` service in GitHub CI as well. **No deployed database, no real queue, no real S3 bucket.** The backend's own deployment login (separate from the already-granted `tankapi_backend` application role) is not done. |
| `simulator/` | Produces every Phase 1 signal, with fault injection, outage replay and batch messages; tested on the host. |
| `dashboard/` | TypeScript/React SPA: scaffold, layout, one-screen overview with tank mimic, colour design, and since S-137/S-138 a real HTTP client wired to the local backend (`VITE_API_MODE=http`). Runs on a developer machine against the local backend only — **not deployed anywhere**: no AWS storage, no CDN, no public URL. |
| `hardware/` | Bill of materials and wiring notes only. The pin mapping has been delivered and used (S-131); schematics and hardware test records stay private, never in this repo. |
| `interfaces/` | CBOR record schema and versioned signal list, current with the firmware, backend and dashboard. |
| `docs/` | ADR-0003 to 0009 merged and amended. ADR-0001 is still Proposed; **ADR-0002 (hardware) is still unwritten and is the EE's**, even though the pin mapping it will record has been delivered. Every Phase 1 story has a spec in `docs/stories/`. |
| `infrastructure/` | Terraform blueprints and a Cognito pre-token Lambda source exist as reviewed code, **never applied**. No Terraform state, no AWS account, no deployed resource. |
| `scripts/` & `.github/` | CI jobs for firmware, simulator, backend, esp32 and dashboard, each with an 80% line-coverage gate, plus `pr-policy`, `interfaces-review` and a backend Docker build that pushes to GitHub Container Registry (not AWS). All five workflow files are valid since S-144. |

---

## 2. Repository and release state

Read from GitHub on 2026-12-08 after PR #300 merged:

- **S-149 (issue #321) open, in progress.** S-153 (#322) and S-154 (#324) merged as PRs #323 and #325. Stories S-001 to S-150 are closed except where noted; S-037 and S-134 were closed as *not planned*. S-151 and S-152 are specced/blocked; S-149 is specced with its bench procedure and still blocked on provisioning.
- Merged on 8 Dec 2026: S-135 (#285), S-136 (#287), S-137 (#290), S-138 (#291), S-139 (#293), S-140 (#295), S-141 (#298), S-142 (#300), S-143 (#302), S-144 (#305), S-145 (#306). Merged 9 Dec 2026: S-146 (#308), S-147 (#310).
- **`develop` is 140 commits ahead of `main`, and the repository has no version tags at all.** Nothing has been released and Phase 1 has never been cut to `main`. Whether to tag a `v0.1.0` is the tech lead's decision, not scheduled.
- **Milestones are barely used:** Sprint 1 holds 31 closed issues and Sprint 4 holds 4; Sprint 2 and Sprint 3 are empty, though roughly a hundred stories passed through in between. Milestone hygiene has not been kept up.
- cbor2 stays pinned at 5.9.0 across simulator and backend with `<6` ceilings; the 6.x upgrade is **deferred to Phase 2** (tech lead, PR #279, 7 Dec 2026; recorded in S-142). Do not propose it in Phase 1.

---

## 3. What is genuinely blocking a real deployment

1. **No AWS account has been opened.** ADR-0007's three gates must pass first and have not: written Siemens/Astec hosting confirmation, the free-tier-only IoT Core proof of concept (approved, not yet run), and a Tiger Cloud eligibility and sizing check. Agents never open cloud accounts. Until those pass, the Cognito pool, IoT Core rule, SQS queue, Terraform `apply` and the S3 buckets the audit copy and raw archive target stay code and local/mocked tests only (S-113 to S-117, S-124).
2. **The EE's remaining hardware work:** ADR-0002 is unwritten, and the ESP32's real-hardware bring-up and the FRDM-to-ESP32 end-to-end test need the boards. The end-to-end test is also blocked in software until `esp32/app/provision.py` writes the NVS keys the firmware reads (S-149 finding 1).
3. **The backend's own deployment login**, distinct from the `tankapi_backend` application role already granted in S-104.
4. **The dashboard has no deployment target** while the cloud gates are closed.

---

## 4. Known defects and alerts

Not fixed; each needs scheduling by the tech lead.

| Item | Detail |
|---|---|
| Broken workflow | **Fixed by S-144** (PR #305). `.github/workflows/audit-bucket-setup.yml`, added with S-117, held only comments � a manual AWS CLI runbook with no `on:`, `jobs:` or `name:` key � so GitHub started it on every push to `develop` and failed it each time. The runbook moved to `infrastructure/audit-bucket-setup.md` and no workflow replaced it. Nothing in it has been run and no AWS account exists. |
| All npm vulnerabilities | **Fully cleared by S-145 and S-146**: S-145 cleared the `@vitest/mocker` path-traversal (medium); S-146 upgraded `eslint` to 9.39.5 and `@typescript-eslint/*` to 8.75.0, clearing 11 vulnerabilities (5 moderate glob ReDoS, 6 high minimatch ReDoS). All devDependencies; `npm audit` shows zero vulnerabilities. |
| Stale remote branches | Six survived their squash-merges: `feature/S-081-refresh-agents-md`, `feature/S-082-backend-level-volume`, `feature/S-125-main-tank-screen`, `feature/S-126-colour-code-with-text`, `feature/S-131-board-overlay`, `feature/S-134-upgrade-cbor2` (the last from closed PR #279). Harmless, but branch auto-delete is not catching everything. |

---

## 5. Order of work

There is no approved order beyond the story in hand (AGENTS.md section 10); the tech lead chooses each one. Do not infer a roadmap or a completion percentage from this file — read `docs/stories/README.md` for what has actually merged.

Candidates after S-149, none ordered: the fix to `esp32/app/provision.py` that unblocks the bench run (host-verifiable, no hardware); the GPIO/SPI driver glue that reads the S-154 overlay's inputs on the real board; the 4-20 mA analogue inputs on the real board; the FRDM-to-ESP32 end-to-end test (S-064 batch over the real UART link, with broker-outage replay); the invalid-certificate rejection case and 4G failover (needs the A7672S antenna and a SIM); the FRDM watchdog proof on real hardware (S-151 specced it; blocked until the tech lead and EE authorise the safety-path silicon-watchdog work, and until a FRDM SNTP network path is decided); the dashboard's deployment; and CHORE-03. ADR-0007's gates and ADR-0002 wait on people, not on code.
