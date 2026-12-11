# S-152: ESP32 real-hardware network bring-up and failover testing

- Story ID: S-152 (issue #319). Type: story. Priority: Must (proves S-121 on real hardware). Points: [Confirm].
- Component: firmware (`esp32/`, ESP-IDF). Review flags: one collaborator other than the author (`prinz-assists` as QA owner). **EE** needed for board hardware access only, not for an approval gate — no safety path touched.

## Goal

Bring the ESP32-S3 + A7672S board up on real hardware with the production `esp32/app` (S-148) and the provisioning mechanism (S-150), and prove all Phase 1 network requirements: Wi-Fi connectivity, 4G failover, MQTT over TLS to AWS IoT Core, batch publish with PUBACK, and offline record replay. This is the first full network bring-up of the ESP-IDF glue (S-121) on real hardware against a real broker and validates the failover state machine, TLS mutual authentication, and delivery confirmation under real network conditions.

This unblocks the FRDM-to-ESP32 end-to-end bench run (S-149) and the full uplink pipeline integration.

## Phase check

Phase 1: sense, transmit, see. The ESP32 only forwards records the FRDM produces; it holds no data of its own (ADR-0004 decision 3). Send-only: the device publishes, nothing is commanded back (AGENTS.md section 1). No control, no actuation, no new sensors, nothing routed to or from the hardwired safety chain. Phase check passes.

## Component(s)

- `esp32/app/` (S-148): the ESP-IDF application wired with the S-121 components, built and flashed to real ESP32-S3 + A7672S hardware.
- `esp32/components/iot-glue/` (S-121): provisioning state management, the failover state machine (Wi-Fi → 4G after 10 s without ack), and MQTT-over-TLS client logic (host-tested logic + ESP-IDF wrappers).
- `esp32/components/publisher/` (S-064): batch publisher, exercised on real hardware for the first time.
- `shared/link-protocol/` (ADR-0004 decision 5): the framed UART link, exercised in reception from the FRDM (deferred to S-149 end-to-end, so the FRDM side is not tested here).
- Provisioning mechanism (S-150): the method to write device credentials to NVS on the real board, proved to work before the bench run.
- Broker: AWS IoT Core on the approved free-trial account (region ap-southeast-2), with an active device certificate and scoped policy from S-147.

## Decisions already made

- **Wi-Fi first, then 4G failover.** ADR-0004 decision 2: Wi-Fi is primary; 4G (A7672S over PPP) is backup. This story tests both paths on real hardware.
- **ESP-IDF v6.1.1**, built on Windows under a space-free `IDF_TOOLS_PATH` (`C:\esp\tools`, per S-147 toolchain note).
- **UART wiring** (S-148 [Confirm] 3, connected 2026-12-09): ESP32 J6 pin 7 (GPIO4, UART1 TX) → FRDM Arduino `D0` (LPUART2 RX); J6 pin 9 (GPIO5, UART1 RX) → FRDM Arduino `D1` (LPUART2 TX); shared 3V3 and GND; 115200 8-N-1, no level shifter, no flow control.
- **Provisioning** (S-150): the mechanism produces an NVS binary flashed at offset 0x9000; `esp32/app` loads device ID, Wi-Fi credentials, MQTT endpoint and certificates from NVS on boot and logs that it is provisioned.
- **Failover timing** (S-121 decision): Wi-Fi → 4G after 10 s without ack from the cloud; 4G → Wi-Fi after a 2-min steady WIFI period. Testable via the state-machine logic and bench observations.
- **MQTT QoS 1 with PUBACK** (ADR-0004 decision 7): the publisher waits for the broker's PUBACK before confirming to the FRDM. This proves delivery confirmation on real hardware.
- **No secrets in the repo** (ADR-0005): provisioning credentials live in `.env` (git-ignored) and on the board in NVS; never committed.
- **AWS IoT Core free-trial account** (approved test environment): approved in ADR-0007 as the free-tier-only PoC. The device certificate (a8298cac..., from S-147) and policy `tank-device-PoC-001` (Connect as `device-PoC-001`, Publish to `tank/device-PoC-001/records` only) already exist.

## Files to create or change

- `docs/stories/S-152-esp32-real-network.md`: this spec.
- `esp32/app/README.md` (from S-148): augment with real-hardware bring-up steps, Wi-Fi + 4G failover testing, and the bench verification checklist.
- `PROJECT-STATUS.md` and `docs/stories/README.md` row: updated at the end (Definition of Done, AGENTS.md section 8).
- Bench evidence (serial logs from both boards, broker-side records, Wi-Fi + 4G failover observations, wiring notes): kept **outside the public repo** where they contain network identifiers or customer data (AGENTS.md section 3). Only the non-sensitive summary (failover timing, throughput, any defects and fixes) goes in this spec's "Bench result" section.
- Any firmware defect found on the bench goes into its own PR and its own story, not into this one.

## Interfaces touched

- Link: the FRDM-to-ESP32 UART link (`shared/link-protocol/`), exercised in real signal reception on the ESP32 side (the FRDM side tested in S-149 end-to-end).
- Records: `interfaces/records.cddl` batch message (S-062), exercised on a real network. cbor2 stays at 5.9.0 (S-142).
- MQTT topic `tank/{device_id}/records` (ADR-0004 decision 6, decided layout).
- NVS namespace `tank` (S-150 provisioning): read on boot, **not changed** by this story.
- No backend, dashboard, FRDM-firmware or simulator change.

## Acceptance criteria

1. The ESP32-S3 + A7672S board boots from the flashed `esp32/app` on real hardware with the S-150 provisioning mechanism. Serial logs captured from both ESP32 (GPIO43 USB) and FRDM (the debug UART).

2. Provisioning verified: the app reads all seven NVS keys (device ID, Wi-Fi SSID/password, MQTT endpoint, root CA PEM, client certificate PEM, client key PEM) from the `tank` namespace on boot and logs successfully that it is provisioned and ready to connect.

3. **Wi-Fi bring-up:** the ESP32 joins the bench Wi-Fi SSID from provisioned credentials without exposing the password in any log. DHCP address assigned and noted; connection time and RSSI recorded. Wrong or missing credentials are reported clearly (not silently retried forever).

4. **MQTT over TLS to AWS IoT Core:** the ESP32 opens a mutual-TLS session to the configured IoT Core endpoint using the per-device certificate (a8298cac..., from S-147) and the root CA from NVS. The server authenticates the device and accepts the connection. Recorded: endpoint, certificate details, connection time.

5. **Invalid-certificate rejection (S-147 criterion 4, reject half):** a connection attempt with a wrong or absent client certificate is rejected by the broker with TLS error; it does not silently retry forever and never publishes.

6. **MQTT publish and PUBACK:** the app can publish a test record batch to `tank/device-PoC-001/records` at QoS 1, the broker returns `MQTT_EVENT_PUBLISHED` (the PUBACK) within the expected time, and the app correctly identifies the message ID in the ack. Recorded: topic, QoS, timestamp, round-trip time for PUBACK.

7. **4G failover on real hardware:** when Wi-Fi is unavailable or the bench AP is powered off (simulating a network outage), the failover state machine transitions from Wi-Fi to 4G **after 10 seconds** without acknowledgement from the cloud. The ESP32 brings up the A7672S modem and attempts a PPP connection over 4G. If a 4G connection is established, an MQTT session is opened and publishes succeed. If 4G is not available (no antenna or SIM), the app logs the failover attempt and waits for Wi-Fi to return or times out gracefully. Recorded: when failover was triggered, which path succeeded.

8. **Failover recovery:** when Wi-Fi becomes available again (AP powered back on or reconnected), the failover state machine transitions back from 4G to Wi-Fi **after a 2-minute steady Wi-Fi period** as designed. MQTT publishes resume on Wi-Fi. Recorded: recovery time, which path is active.

9. **Offline and replay:** with Wi-Fi or 4G connected and the app publishing, the cloud connection is interrupted (network drop, AP shutdown, IoT Core subscription stopped). Acknowledgements stop arriving. The app detects this after 10 seconds (based on S-121 failover timing) and logs that confirmation is waiting. When the connection recovers, any test batches sent while offline are retried (via the publisher backlog, if the FRDM provides them) or confirmed immediately if the FRDM link has held the batch. Recorded: how many scans or records were buffered and replayed, any gaps, any duplicates.

10. **Failover state machine on real hardware:** the `tank_iot_failover_tick()` logic from S-121 is exercised under real network conditions (Wi-Fi + 4G transitions, latency, signal loss). The 10 s timeout and 2-min recovery windows are observed or logged. Pure logic stays intact (host-tested in S-121); only the ESP-IDF thin wrappers and real-network timing are verified here.

11. No secret (Wi-Fi password, private key, certificate private material, endpoint if sensitive) appears in the repo, in a committed log, or in the PR. `.env` carries provisioning placeholders only.

12. Every failure or unexpected behaviour found during bring-up is written up with its symptom, cause and fix or status. Nothing is silently skipped or deferred unless scheduled as its own follow-up story.

## Test plan

- **Build regression (CI/host):** `bash scripts/ci/run-component.sh esp32` — the host tests and 80% gate on `esp32/components/` are unchanged (the app composition and ESP-IDF wrappers did not disturb the host-tested logic). Run before the bench test.
- **Bench, real hardware (after spec approval and once S-150's provisioning mechanism is ready):**
  1. Flash the provisioning binary to the board's NVS (0x9000, 64 KB) using esptool or the S-150 method.
  2. Flash the `esp32/app` image to the board using esptool.
  3. Connect the board to power and serial (GPIO43 USB) and capture logs.
  4. Verify provisioning: the app boots, reads NVS, logs the device ID and MQTT topic, and reports "provisioned and ready".
  5. Connect the bench Wi-Fi and verify DHCP address and RSSI.
  6. Connect MQTT and verify mutual-TLS handshake with the IoT Core endpoint.
  7. Publish one test batch and verify the broker PUBACK.
  8. Shut down the bench AP (simulating Wi-Fi loss).
  9. Wait 10–15 seconds and verify that failover to 4G is attempted (or logged if no antenna/SIM).
  10. Power the AP back on and wait for Wi-Fi reconnection.
  11. Verify that failover returns to Wi-Fi after at most 2–3 minutes of steady Wi-Fi.
  12. Test the invalid-certificate case (optional if cert rotation is available).
  13. Test offline and replay: drop the connection, hold test batches (or mock them from the CLI), restore, and verify replay.
  14. Capture serial logs and broker-side message records; store outside the repo.
- **Evidence:** serial logs (both boards), broker message record, Wi-Fi + 4G transition times, any defects and their fixes. Stored outside the public repo where they contain network identifiers.
- **Coverage gate is not changed by this story;** no new firmware logic is expected. If a fix adds logic, it is covered in its own PR under the 80% gate.

## Out of scope

- Secure boot and flash encryption on site units (ADR-0006: site units only, later).
- Cognito, Terraform, S3 or any cloud service beyond the already-approved IoT Core free-tier PoC.
- The FRDM firmware, backend and dashboard code (exercised via real batches, no code changes expected).
- The cbor2 6.x upgrade (deferred to Phase 2, S-142).
- Any change to `pr-policy.yml`, CODEOWNERS, or safety paths.
- Hardware schematics and hardware review records (never in this public repo, AGENTS.md section 3).

## Open questions

- **[Confirm] 1 — 4G antenna and SIM availability.** If the A7672S antenna and a SIM are available on the bench machine by the time this story starts, full 4G failover testing (criteria 7–8) can be completed. If not, the failover attempt is logged and the story documents that the full 4G test is deferred to a later story once hardware is ready.
- **[Confirm] 2 — Wi-Fi test network.** The bench Wi-Fi SSID and password are provisioned locally and never committed. Confirm the bench network's SSID for this bring-up.
- **[Confirm] 3 — Points estimate** once criteria scope is settled (depends on 4G availability).

## PR checklist notes

- Branch `feature/S-152-esp32-network-bring-up` from `develop`. Title `feat(firmware): ESP32 real-hardware network bring-up and failover testing (S-152)`. `Closes #319`.
- All 7 checklist items ticked honestly; tick "Tests added or updated" only if new host-tested logic was added (not expected for this bring-up story).
- No `safety` label (no safety path touched). ESP32 PRs use the `firmware` title scope (`pr-policy` has no `esp32` scope).
- Co-author `prinz-assists` only.
