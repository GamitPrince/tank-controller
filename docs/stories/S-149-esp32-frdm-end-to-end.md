# S-149: FRDM → ESP32 → IoT Core end-to-end bench bring-up

- Story ID: S-149 (issue #313). Type: story. Priority: Must (first real end-to-end proof of the full uplink path). Points: 3 (bench integration, no new repo logic expected; more only if a fix is forced).
- Component: firmware (`esp32/`, ESP-IDF; FRDM `firmware/app/` exercised). Review flags: one collaborator other than the author (`prinz-assists` as QA owner). **EE** needed for bench hardware access only (both boards, the UART wiring), **not** an approval gate — no safety path is touched.

## Goal
Run the full Phase-1 uplink end to end on real hardware, over the FRDM-to-ESP32 UART link that was wired and connected on 2026-12-09 (S-148 [Confirm] 3): the FRDM-MCXN947 produces a real batch, forwards it over UART to the ESP32-S3 running the real `esp32/app` (built in S-148), the ESP32 publishes it as one QoS 1 MQTT message to AWS IoT Core on `tank/{device_id}/records`, the broker PUBACKs, and the ESP32 writes DELIVERED back to the FRDM. This closes S-147 criterion 5 (real S-064 batch over the UART link) and criterion 6 (broker-outage replay), and S-148 criterion 7 (the deferred bench run). This is device integration bring-up only — **no new features and no repo code changes** unless a bring-up defect forces a fix, which is raised as its own follow-up story and PR.

## Phase check
Phase 1: sense, transmit, see. The FRDM senses and buffers; the ESP32 only forwards records the FRDM already produced and holds nothing of its own (ADR-0004 decision 3). Send-only: the device publishes, nothing is commanded back (AGENTS.md section 1). The only frame the ESP32 writes to the FRDM is DELIVERED (a sequence number, S-043). No control, no actuation, no new sensors, nothing routed to or from the hardwired safety chain. Phase check passes.

## Component(s)
- `esp32/app/` (S-148) flashed to the ESP32-S3 + A7672S on COM6, built with ESP-IDF v6.1.1, tools on a space-free `IDF_TOOLS_PATH` (`C:\esp\tools`, per the S-147 toolchain note).
- FRDM `firmware/app/` (S-060/S-061) with the real board overlay (S-131) flashed to the FRDM-MCXN947, producing and forwarding batches (S-062/S-063/S-064) over the link.
- `shared/link-protocol/` framed UART link (ADR-0004 decisions 4–5), exercised on both ends, **not changed**.
- Broker: AWS IoT Core on the approved free-trial account (region ap-southeast-2), with the active device certificate and the scoped policy `tank-device-PoC-001` (Connect as `device-PoC-001`, Publish to `tank/device-PoC-001/records` only) already in place from S-147.

## Decisions already made
- **Wi-Fi only.** 4G/PPP over the A7672S stays deferred until the antenna and a SIM are available (ADR-0004 decision 2/8). The ESP32 board takes 3.3 V from the FRDM, so the A7672S (fed from `VIN`) stays off, consistent with the S-148 wiring note.
- ADR-0004 decision 3: ESP32 is the comms helper; the FRDM keeps the data and the buffer.
- ADR-0004 decision 7: MQTT over TLS, QoS 1, per-device certificate, outbound only (WebSocket on 443 if 8883 is blocked).
- ADR-0004 decision 8 / S-064: backlog replayed oldest-first; the FRDM owns the backlog. DELIVERED is written back only after the broker PUBACK.
- ADR-0005: per-device key made on the board and never leaves it; ESP32 has its own cert from our private CA; no secrets in the public repo; each device publishes only to its own topic.
- S-148: `esp32/app` already wires the real S-064 flow in code (`tank_publisher_on_record` → publish → `tank_publisher_on_puback` → `tank_link_endpoint_confirm`). This story runs that wired flow on real silicon for the first time with a real FRDM batch.
- UART wiring (S-148 [Confirm] 3, connected 2026-12-09): J6 pin 7 (GPIO4, UART1 TX) → FRDM Arduino `D0` (LPUART2 RX); J6 pin 9 (GPIO5, UART1 RX) → FRDM Arduino `D1` (LPUART2 TX); shared 3V3 and GND; 115200 8-N-1, no level shifter, no flow control.
- Provisioning (endpoint, client id, per-device cert, Wi-Fi SSID/password) lives in `.env` (git-ignored) and on the board in NVS; never in the repository.

## Files to create or change
- `docs/stories/S-149-esp32-frdm-end-to-end.md`: this spec.
- `PROJECT-STATUS.md` and the `docs/stories/README.md` row: updated at the end of the story (Definition of Done, AGENTS.md section 8).
- Bench evidence (serial logs from both boards, broker-side message record, wiring/board-revision notes): kept **outside the public repo** where it contains network identifiers or hardware review records (AGENTS.md section 3). Only the non-sensitive bring-up summary is appended to this spec, as the S-147 "Bench result" section was.
- Any firmware or app fix found on the bench goes into its own PR and its own story, not into this one.

## Interfaces touched
- Link: FRDM-to-ESP32 UART link (`shared/link-protocol/`). Exercised on real hardware, **not changed**.
- Records: `interfaces/records.cddl` batch message (S-062). Exercised, not changed. cbor2 stays at 5.9.0 for all of Phase 1 (S-142).
- MQTT topic `tank/{device_id}/records` (ADR-0004 decision 6, decided layout).
- No backend, dashboard, FRDM-firmware or simulator change.

## Acceptance criteria
1. Both boards boot from flashed images on real hardware: `esp32/app` on the ESP32-S3 (COM6) and `firmware/app` with the S-131 real overlay on the FRDM-MCXN947. Serial logs from both captured.
2. The ESP32 loads its device ID and per-device certificate from NVS (ADR-0005), joins the bench Wi-Fi from provisioned credentials, and opens an MQTT-over-TLS session to the IoT Core endpoint — no secret compiled into either image or committed.
3. **End-to-end happy path:** the FRDM produces a real batch (up to five one-second records, S-062), sends it over the UART link; the ESP32 publishes it as **one** QoS 1 message on `tank/device-PoC-001/records`; the broker PUBACKs; the ESP32 writes DELIVERED back to the FRDM for that batch's sequence number, and the FRDM advances its backlog. Recorded: batch sequence number, topic, QoS, broker-side receipt, round-trip time.
4. The broker-side message is observed independently (IoT Core MQTT test client subscribed to the topic, or the ingest path) and its CBOR decodes to the records the FRDM sent. Content is not merely assumed from the ESP32 log.
5. **Broker-outage replay (S-147 criterion 6):** with the FRDM producing, the broker connection is interrupted (network/AP drop or IoT Core subscription stopped). Confirmation stops, the FRDM retains the backlog, and on recovery the backlog is replayed **oldest-first** with no gaps and no duplicates past what S-070 de-dupes. Verified against the FRDM flash log and the broker-side records.
6. **Invalid-certificate rejection (S-147 criterion 4, reject half):** a connection attempt with a wrong or absent client certificate is rejected by the broker and reported clearly in the serial log; it never silently retries forever and never publishes.
7. Missing or invalid provisioning (no cert, no device ID, bad Wi-Fi credentials) is reported clearly in the serial log and does not silently retry forever or publish on a wrong topic (confirms S-148 criterion 5 on real hardware).
8. No secret (Wi-Fi password, private key, certificate private material) appears in the repo, in a committed log, or in the PR.
9. Every failure found during bring-up is written up with its symptom, cause and fix or status. Nothing is silently skipped.
10. **4G failover stays deferred** (no antenna/SIM): the `tank_iot_failover_tick` path is present and reachable but exercised on real 4G only in a later story.

## Test plan
- **Bench, real hardware (after spec approval):** flash both boards; capture serial logs from each; confirm ESP32 Wi-Fi join + MQTT-TLS connect to IoT Core; drive one real FRDM batch end to end and verify the broker PUBACK and the DELIVERED written back; subscribe on the broker side and decode the CBOR; interrupt the broker and verify oldest-first replay on recovery; attempt an invalid-certificate connect and verify rejection.
- **Host regression:** `bash scripts/ci/run-component.sh esp32` and the firmware job stay green unchanged — the bring-up must not touch host-tested logic. Run them if any fix lands.
- **Evidence:** serial logs and the broker-side record stored **outside** the repo where they contain network identifiers; the non-sensitive summary appended to this spec.
- Coverage gate is not changed by this story; no new firmware logic is expected. Any fix that adds logic is covered in its own PR under the 80% gate.

## Out of scope
- 4G/PPP failover and 2G backup (deferred until antenna and SIM are available).
- Secure boot and flash encryption on site units (ADR-0006: site units only, later).
- Cognito, Terraform, S3 or any cloud service beyond the already-approved IoT Core PoC.
- Changes to FRDM firmware, backend, dashboard, simulator, or the link library (only exercised; a bench defect fix is its own story).
- Any change to `pr-policy.yml`, CODEOWNERS, `.github/workflows/*`, or safety paths.
- The cbor2 6.x upgrade (deferred to Phase 2, S-142).
- Phase 2 sensors, control, analytics.
- Hardware schematics and hardware review records (never in this public repo, AGENTS.md section 3).

## Blocking issue: NVS provisioning mechanism

**S-149 bench run is blocked on ESP32 NVS provisioning.** The `esp32/app` application expects per-device credentials (device ID, Wi-Fi SSID/password, MQTT endpoint, PEM certificates) in the NVS namespace `tank` at boot. The standard ESP-IDF `nvs_partition_gen.py` tool (used to create a provisioning binary from a CSV) does not correctly embed or resolve PEM file content when using `file` encoding in the CSV. The provisioning binary is generated and flashed to the correct offset (0x9000), but the NVS namespace remains empty on the device, and the app exits with "not provisioned".

**Root cause likely:** the `file` encoding in `nvs_partition_gen.py` expects file paths to be resolved at binary-generation time, but the paths are not being correctly resolved by the tool on this system, resulting in an empty NVS binary despite successful flash.

**Impact:** The app boots, reads NVS, finds no provisioning, and exits without attempting Wi-Fi or MQTT. This prevents the bench test from running.

**Workarounds attempted:**
1. Using `file` encoding in CSV with absolute paths: NVS remains empty.
2. Embedding PEM content directly in CSV as escaped strings: CSV parser breaks on embedded newlines in PEM.
3. Erasing NVS partition before flashing provisioning: app reinitializes NVS and still finds it empty.

**Resolution path:** A follow-up story should build a provisioning mechanism that works: either a Python script using esp-idf's NVS Python API, a modified CSV format, or credentials embedded at build time for bench. This unblocks S-149 and all future ESP32 bench work.

## Open questions
All settled by the tech lead on 2026-12-10, before the bench run. NVS provisioning became a blocker during implementation.

- **[Confirm] A — issue number. Resolved: #313.**
- **[Confirm] B — FRDM side. Resolved:** the FRDM-MCXN947 is already flashed with `firmware/app` and producing/forwarding batches on real hardware, so S-149 is a clean end-to-end run and does not cover FRDM bring-up (that stays its own concern if a defect surfaces).
- **[Confirm] C — points. Resolved: 3.**
- Tech-lead alert: this story reaches the **AWS IoT Core** step and was flagged to and approved by the tech lead before the bench run (standing rule). The S-147 account, active cert and scoped policy are reused; no new cloud account or paid service.

## PR checklist notes
- Branch `feature/S-149-esp32-frdm-end-to-end` from `develop`. Title `docs(docs): record the FRDM→ESP32 end-to-end bring-up result (S-149)` if docs-only, or `fix(firmware): ...` if a bench fix is included. `Closes #[issue]`.
- All 7 checklist items ticked honestly; tick "Tests added or updated" only if tests were actually added.
- No `safety` label (no safety path touched). ESP32 PRs use the `firmware` title scope (`pr-policy` has no `esp32` scope); a docs-only PR uses `docs(docs)`.
- Co-author `prinz-assists` only.
