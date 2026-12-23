# Tank-AI Phase 1 Project Status

**Last updated:** 2026-12-23, after S-162, which added the logic of the FRDM's own MQTT publisher, tested with a fake broker only. S-159 (22-23 Dec 2026) brought up the FRDM's own Ethernet port: Zephyr IPv4/DHCP/DNS/SNTP on a new low-priority network thread, bench-tested on the real board with a cable at boot (link up 2.3 s, DHCP address 12.3 s, clock set 72.7 s) and with no cable (scanning continues, link correctly reported down); one known defect, a live cable reconnect after boot is not detected (upstream Zephyr `phy_mii.c` autonegotiation-timeout bug), worked around with a reset. On the strength of that bring-up, the tech lead decided (23 Dec 2026) to drop the ESP32 from Phase 1 communications entirely: the FRDM will run its own MQTT/TLS client directly over Ethernet, not route through the ESP32's Wi-Fi/4G. S-161 (docs only) amended ADR-0004 and ADR-0005 to record this; a follow-up story implements the FRDM MQTT/TLS client and certificate. The S-156 FRDM→ESP32→IoT Core bench history below is kept for the record, but that link path is no longer the Phase 1 plan.
**Status:** Phase 1 code is built and tested locally. With Ethernet, the FRDM can reach a network and keep correct time on its own; its MQTT publisher logic exists since S-162 but is not wired into the application: the device key and certificate, and the MQTT over TLS connection, are still to be built. With the ESP32 dropped from Phase 1 comms (S-161), the ESP32 end-to-end bench work below (S-147 to S-158) stays in the repo as history and dormant code, not the path forward. No real AWS account for the project exists, nothing is deployed. ADR-0007's three cloud gates are the outstanding blocker for any cloud account.

S-160 (22 Dec 2026) applied three pending Dependabot PRs as a reviewed story rather than merging them as Dependabot opened them: seven GitHub Actions bumped (all GitHub-owned), `PyYAML` bumped in both `firmware/` and the simulator, and the simulator's `ruff` bumped. The same Dependabot group also proposed bumping `cbor2` to 6.3.0 and widening its Phase 1 ceiling — declined and reverted, since cbor2 stays pinned at 5.9.0 for all of Phase 1 (S-142). No functional change to Phase 1 itself.

S-161 (23 Dec 2026, docs only): the tech lead decided to drop the ESP32 from Phase 1 communications entirely, confirmed by the FRDM's Ethernet bring-up on bench (S-159, PR #345). The FRDM now runs its own MQTT/TLS client directly over Ethernet instead of relaying through the ESP32 over UART. ADR-0004 and ADR-0005 each gained an Amendments (23 Dec 2026) section recording this: the ESP32 role and the two-tier Wi-Fi/4G failover are void for Phase 1, the per-device key and certificate move to the FRDM, and `esp32/`, `shared/link-protocol/` and the FRDM's UART uplink thread stay in the repo dormant, not deleted; the ESP32-S3+A7672S module stays in the hardware BOM, unused. No code changed. Building the FRDM's own MQTT/TLS client and certificate is a follow-up story, not yet started.

This file is a short folder-level summary, refreshed as part of every story's Definition of Done (AGENTS.md section 8). The per-story status is the table in [`docs/stories/README.md`](docs/stories/README.md), which is the source of truth when the two disagree; the standing rules and the full state are in [`AGENTS.md`](AGENTS.md).

---

## 1. Folder-by-folder, local state only

| Folder | State |
|---|---|
| `firmware/` | Every Phase 1 plant signal is read (level switches, alarm/trip contacts, six PT100s, equipment status, radar/pressure 4-20 mA), with the flash log, CBOR encoding, framed UART link and uplink thread built and tested. The EE delivered the pin mapping on 2026-12-08 and S-131 built the real FRDM-MCXN947 board overlay, bench-tested on the real board: all 16 digital inputs and all 6 PT100s read and verified, no write path to the hardwired safety chain (test record filed privately by the EE). Health signals and the watchdog supervisor (S-123) are proven on `native_sim` only; the real silicon watchdog and its safe-state reset are not wired. Since S-158 the application reports what it brings up, what it produces and what the link confirms, at level INF. **Since S-159 the FRDM also has Ethernet and a working SNTP clock, bench-proven on real hardware** — link up, DHCP address and clock set with a cable at boot, scanning unaffected with no cable. One known defect: a live cable reconnect after boot is not detected (upstream Zephyr PHY driver bug); a reset is the workaround. **Since S-161 (23 Dec 2026): the ESP32 is dropped from Phase 1**, so the FRDM will publish over this Ethernet link itself. S-162 added the publisher logic (batches, topic, delivered only after the PUBACK), tested with a fake broker and not yet wired in; S-163 added the device's own key and certificate request, tested on `native_sim` and built for the real board but not yet run on it, with standard key storage that is good enough for bench units only; loading the certificates, TLS and the real connection remain; the FRDM-to-ESP32 UART uplink thread stays in the code, unused. |
| `esp32/` | **Dropped from Phase 1 communications (S-161, 23 Dec 2026); code kept in the repo dormant, not deleted.** The link library, batch-publisher logic and the ESP-IDF glue (S-121: Wi-Fi/4G failover, MQTT TLS client, provisioning) are written and host-tested with Unity. S-147 proved the board on a real network with Espressif's example firmware (Wi-Fi join, mutual-TLS MQTT to AWS IoT Core, broker-acknowledged QoS 1 publish). S-148 added our own application in `esp32/app/`: an ESP-IDF project for esp32s3 that registers the components, loads provisioning from NVS, brings up Wi-Fi and MQTT TLS, and drives the S-064 flow (UART batch in, one QoS 1 publish, DELIVERED after PUBACK). S-155 fixed three defects in the NVS provisioning script, and S-156 corrected its CSV columns to `type=file, encoding=string`. S-156 ran the end-to-end bench on the real boards: the ESP32 provisioned from NVS, joined Wi-Fi and opened MQTT-TLS, once the Root CA was changed to AmazonRootCA1 to match the RSA device certificate, but no record ever reached it over the link. This whole path is now history: the FRDM runs its own MQTT/TLS client directly (ADR-0004, ADR-0005 amendments, S-161), and the ESP32-S3+A7672S module stays in the hardware BOM unused, for a possible future phase. Host tests and the 80% gate unchanged (93.4% lines). |
| `backend/` | FastAPI app, CBOR decode, ingest, readings, ownership, auth, audit trail, level/alarm/threshold logic, per-minute aggregates, settings change log, device claim flow, per-plant/per-tank limits, raw archive and retention trimming: all built and pytest-tested. SQLite in CI plus an opt-in local PostgreSQL + TimescaleDB, and since S-112 a real `timescale/timescaledb:2.30.0-pg18` service in GitHub CI as well. **No deployed database, no real queue, no real S3 bucket.** The backend's own deployment login (separate from the already-granted `tankapi_backend` application role) is not done. |
| `simulator/` | Produces every Phase 1 signal, with fault injection, outage replay and batch messages; tested on the host. |
| `dashboard/` | TypeScript/React SPA: scaffold, layout, one-screen overview with tank mimic, colour design, and since S-137/S-138 a real HTTP client wired to the local backend (`VITE_API_MODE=http`). Runs on a developer machine against the local backend only — **not deployed anywhere**: no AWS storage, no CDN, no public URL. |
| `hardware/` | Bill of materials and wiring notes only. The pin mapping has been delivered and used (S-131); schematics and hardware test records stay private, never in this repo. |
| `interfaces/` | CBOR record schema and versioned signal list, current with the firmware, backend and dashboard. |
| `docs/` | ADR-0003 to 0009 merged and amended; ADR-0004 and ADR-0005 gained a further Amendments (23 Dec 2026, S-161) section each, dropping the ESP32 from Phase 1 and moving the device key/certificate to the FRDM. ADR-0001 is still Proposed; **ADR-0002 (hardware) is still unwritten and is the EE's**, even though the pin mapping it will record has been delivered. Every Phase 1 story has a spec in `docs/stories/`. |
| `infrastructure/` | Terraform blueprints and a Cognito pre-token Lambda source exist as reviewed code, **never applied**. No Terraform state, no AWS account, no deployed resource. |
| `scripts/` & `.github/` | CI jobs for firmware, simulator, backend, esp32 and dashboard, each with an 80% line-coverage gate, plus `pr-policy`, `interfaces-review` and a backend Docker build that pushes to GitHub Container Registry (not AWS). All five workflow files are valid since S-144. |

---

## 2. Repository and release state

Read from GitHub on 2026-12-23, after PR #347 merged:

- **One issue is open, #348 (S-162); every other issue is closed.** Four were closed as *not planned*: #77 (S-037), #255 (S-125), #257 (S-126) and #274 (S-134).
- Merged 9–10 Dec: S-147 (#310), S-148 (#312), S-149's spec (#314), S-150 (#316), S-151 (#318), S-152 (#320). Merged 11 Dec: S-153 (#323), S-154 (#325), S-149's pre-bench verification (#326), S-155 (#329). Merged 12 Dec: S-156 (#331), S-157 (#333). Since then: S-158 (#335), S-160 (#343), S-159 (#345), S-161 (#347).
- **`develop` is 160 commits ahead of `main`, and the repository has no tags at all.** Nothing has been released and Phase 1 has never been cut to `main`. Whether to tag a `v0.1.0` is the tech lead's decision, not scheduled.
- **The story numbering collided once.** The provisioning fix was written as S-151, which the FRDM watchdog story already held, and became S-155 (#328, PR #329); S-157 renamed its spec file to match. Take the next free number from `gh issue list --state all`, never by guessing.
- **Milestones are barely used:** Sprint 1 holds 31 closed issues and Sprint 4 holds 4; Sprint 2 and Sprint 3 are empty, though roughly a hundred stories passed through in between. Milestone hygiene has not been kept up.
- cbor2 stays pinned at 5.9.0 across simulator and backend with `<6` ceilings; the 6.x upgrade is **deferred to Phase 2** (tech lead, PR #279, 7 Dec 2026; recorded in S-142). Do not propose it in Phase 1.

---

## 3. What is genuinely blocking a real deployment

1. **No AWS account has been opened.** ADR-0007's three gates must pass first and have not: written Siemens/Astec hosting confirmation, the free-tier-only IoT Core proof of concept (approved, not yet run), and a Tiger Cloud eligibility and sizing check. Agents never open cloud accounts. Until those pass, the Cognito pool, IoT Core rule, SQS queue, Terraform `apply` and the S3 buckets the audit copy and raw archive target stay code and local/mocked tests only (S-113 to S-117, S-124).
2. **The EE's remaining hardware work:** ADR-0002 is unwritten, and the ESP32's real-hardware bring-up and the FRDM-to-ESP32 end-to-end test need the boards.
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
| FRDM Ethernet: live reconnect not detected | **Open, S-159.** Plugging the Ethernet cable in while the board is already running never brings the link back up in firmware, confirmed with link LEDs lit on both the FRDM's jack and the switch. Root-caused to an upstream Zephyr `phy_mii.c` bug: a slow autonegotiation after reconnect times out silently (logged at `LOG_DBG` only) and leaves the driver's internal link-up flag stuck true with the network stack never notified, so it never retries. Not a Tank-AI code path; fixing it means a Zephyr change, out of scope. Workaround: reset or power-cycle the board after connecting Ethernet. |

---

## 5. Order of work

There is no approved order beyond the story in hand (AGENTS.md section 10); the tech lead chooses each one. Do not infer a roadmap or a completion percentage from this file — read `docs/stories/README.md` for what has actually merged.

Next for the uplink, proposed in the S-162 spec and not yet approved: S-163 (device key and certificate on the FRDM) and S-164 (MQTT over TLS transport and wiring, against a local test broker). Other candidates, none ordered: the live cable reconnect defect found in S-159, which outage recovery over Ethernet depends on; clock-sync wiring and watchdog proof on real hardware; the dashboard's deployment; and CHORE-03. ADR-0007's gates and ADR-0002 wait on people, not on code.
