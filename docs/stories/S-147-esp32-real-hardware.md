# S-147: ESP32 real-hardware and network bring-up

- Story ID: S-147 (issue #309). Type: story. Priority: Must (first real-network proof of the ESP32 end). Points: [Confirm].
- Component: firmware (`esp32/`, ESP-IDF). Review flags: one collaborator other than the author (`prinz-assists` as QA owner); **EE** is needed for the board and hardware access only, not for an approval gate (no safety path touched).

## Goal
Bring the ESP32-S3 + A7672S board up on real hardware and a real network: provision it, connect over Wi-Fi (primary) with 4G as backup, open a TLS MQTT session to a broker, and run the S-064 batch publisher end to end against it. This is device bring-up only. No new features, no code changes to firmware or backend in this story unless a bring-up defect forces a fix, which would be raised as its own follow-up.

## Phase check
Phase 1: sense, transmit, see. The ESP32 only forwards records the FRDM already produced. Send-only: the device publishes, nothing is commanded back (AGENTS.md section 1). No control, no actuation, no new sensors, nothing routed to or from the hardwired safety chain. Phase check passes.

## Component(s)
- `esp32/components/` (networking, MQTT TLS, provisioning, publisher) as built in S-121 and S-064, flashed to real hardware.
- `esp32/` build via ESP-IDF on the bench machine; the existing host tests in `esp32/tests/` stay as they are.
- Board: ESP32-S3 + A7672S (ADR-0002 and ADR-0004 decision 2). Specs were not verified in ADR-0002 [Confirm].

## Decisions already made
- **Wi-Fi bring-up only (no SIM/4G yet).** ADR-0004 decision 2 (Wi-Fi primary, 4G backup) will be tested later when the A7672S antenna and a SIM are available. This story tests Wi-Fi connectivity and MQTT over TLS only.
- ADR-0004 decision 3: the ESP32 is the comms helper; the FRDM keeps the data and the buffer. The ESP32 holds no records of its own beyond what it needs to publish.
- ADR-0004 decision 7: MQTT over TLS, QoS 1, per-device certificates, outbound only (WebSocket on 443 if 8883 is blocked).
- ADR-0004 decision 8: two-tier failover will be tested in a follow-up once 4G is available.
- ADR-0005: per-device key made on the board and never leaves it; the QR code carries only the device ID; ESP32 has its own cert from our private CA; no secrets in the public repo.
- ADR-0006: ESP-IDF, C, Unity tests; secure boot and flash encryption on site units only (not on bench units in this story).
- S-064: one MQTT message per batch on `tank/{device_id}/records`, confirmed back to the FRDM only after the broker's acknowledgement.
- S-121: networking, MQTT TLS and provisioning logic is host-tested only. This story is its first run on real hardware.
- Broker: AWS IoT Core on the user's free trial account (approved test environment, free tier). Endpoint, certificates and credentials stored in `.env` (git-ignored). The bench Wi-Fi SSID and password are configured at bench time and never written into the repository.

## Files to create or change
- `docs/stories/S-147-esp32-real-hardware.md`: this spec.
- `PROJECT-STATUS.md` and `docs/stories/README.md` row: updated at the end of the story (Definition of Done, AGENTS.md section 8).
- Bring-up notes (test records, wiring, board revision, network results): kept **outside the public repo** if they include hardware review records or customer data (AGENTS.md section 3). Only the non-sensitive bring-up summary goes in `docs/`.
- Any firmware fix found on the bench goes into its own PR and its own story, not into this one.

## Interfaces touched
- Link: the FRDM-to-ESP32 UART link (ADR-0004 decision 4, `shared/link-protocol/`). Exercised, not changed.
- Records: `interfaces/records.cddl` batch message (S-062). Exercised, not changed. cbor2 stays at 5.9.0 for all of Phase 1 (S-142).
- MQTT topic `tank/{device_id}/records` (ADR-0004 decision 6 and the decided layout).
- No backend or dashboard change.

## Acceptance criteria
1. The ESP32-S3 + A7672S board boots from a flashed ESP-IDF image on real hardware, with serial logs captured.
2. Provisioning: the bench Wi-Fi SSID and password are configured without being committed to the repo (`.env` file, git-ignored). Wrong or missing credentials are reported clearly, not silently retried forever.
3. Wi-Fi connects to the real access point and obtains an address. Recorded: RSSI, connect time, assigned IP.
4. MQTT over TLS connects to AWS IoT Core with a per-device certificate; the broker rejects a connection with a wrong or absent certificate.
5. The S-064 batch publisher sends a real batch from the FRDM over the UART link to the ESP32 and the broker acknowledges it; the ESP32 confirms to the FRDM only after that ack. Recorded: batch message topic, QoS, timestamp.
6. A broker outage (simulated by stopping the test) stops confirmation and backlog is replayed on recovery (verified against the FRDM log).
7. No secret (Wi-Fi password, private key, certificate private material) appears in the repo, in a log committed to the repo, or in a PR.
8. Every failure found during bring-up is written up with its symptom, cause and fix or status. Nothing is silently skipped.
9. 4G failover is **deferred** to a follow-up story once the A7672S antenna and a SIM are available.

## Test plan
- **Bench, real hardware:** flash, serial log, Wi-Fi join, forced Wi-Fi drop to 4G and back, TLS connect with a valid and an invalid certificate, one batch end to end from the FRDM through the ESP32 to the broker, and one broker outage with recovery.
- **Host regression:** `esp32/ci.sh` must still pass unchanged (S-121 host tests), so the bring-up does not silently break the host-tested logic.
- **Evidence:** serial logs and the broker-side message record, stored outside the repo where they contain network identifiers.
- Coverage gate is not changed by this story; no new firmware logic is expected. If a fix adds logic, it is covered in its own PR under the 80% gate.

### Bench result (2026-12-09)
First real-hardware, real-network bring-up, run on the ESP32-S3 + A7672S board (MAC d8:85:ac:a2:a2:50, COM6), **Wi-Fi only**.

- **Firmware used:** Espressif's own `protocols/mqtt` SSL example (ESP-IDF v6.1.1), wired for AWS IoT Core mutual TLS: our client certificate, Amazon Root CA 1, client id and publish topic. It was built and run **outside the repository** (`C:\esp\s147-poc`), so no example or vendor code entered the repo. It is a connectivity proof, not our application.
- **Toolchain note:** ESP-IDF's GCC wrapper sets `XTENSA_GNU_CONFIG` to the toolchain path; under the default tools path (which contains a space in the Windows user name) the 8.3-shortened path never matched the build's `-dynconfig` and every compile failed with "Both 'XTENSA_GNU_CONFIG' and '-dynconfig=' ... pointed different files". Fix: install the tools under a space-free `IDF_TOOLS_PATH` (`C:\esp\tools`). This is the same space-in-path constraint the firmware CI already works around.
- **Result:**
  - Board boots and flashes (criterion 1). ✓
  - Wi-Fi joins the bench AP, DHCP address 192.168.1.x (criterion 3). ✓
  - MQTT over TLS with mutual authentication connects to AWS IoT Core (criterion 4, connect half). ✓
  - One QoS 1 publish to `tank/device-PoC-001/records`; the broker returned a PUBACK (`MQTT_EVENT_PUBLISHED`), i.e. the broker acknowledged the message — the acknowledgement S-064 relies on (criterion 5, broker-ack half). ✓
- **AWS setup done during the test:** the device certificate was `INACTIVE` with no policy, so the broker closed the connection (`ESP_ERR_ESP_TLS_TCP_CLOSED_FIN`, 0x8008). The tech lead activated the certificate; a scoped policy `tank-device-PoC-001` (Connect as `device-PoC-001`, Publish to `topic/tank/device-PoC-001/records` only, per ADR-0005) was created and attached. After that the connect and publish succeeded.
- **Not covered here (deferred):** the invalid-certificate rejection case (criterion 4, reject half); the real S-064 batch over the FRDM-to-ESP32 UART link (criterion 5 exercises only an ESP32-originated publish, not a FRDM batch); broker-outage backlog replay (criterion 6); and all 4G failover (criterion 9). These need the FRDM wired to the ESP32 and, for 4G, the antenna and SIM.
- **Follow-up:** a real `esp32/app/` ESP-IDF application that drives the S-121 components and the S-064 publisher is its own story; this bring-up deliberately did not add it to the repo.

## Out of scope
- 4G failover and 2G backup (deferred to a follow-up once antenna and SIM are available).
- Cognito, Terraform, S3 or any other cloud service beyond IoT Core for this story.
- The FRDM firmware, backend and dashboard code (only exercised, no changes expected).
- Secure boot and flash encryption on site units (ADR-0006: site units only, later).
- Ethernet (not in scope for Wi-Fi bring-up).
- The cbor2 6.x upgrade (deferred to Phase 2, S-142).
- Phase 2 sensors, control, analytics.
- Hardware schematics and hardware review records: never in this public repo (AGENTS.md section 3).

## Open questions
None. All confirmed:
- Board specs verified from KTRON product page (16MB flash, 8MB PSRAM, A7672S with PPP support, Nano SIM, dual USB, UFL antenna connectors).
- Broker: AWS IoT Core on free trial account (approved, free tier).
- Wi-Fi: the bench network's SSID and password are held in `.env` (git-ignored), never in the repository.
- Hardware: board and USB cable ready for bench work.
- 4G/SIM: deferred to a follow-up story (antenna and SIM not yet available).

## PR checklist notes
- Branch `feature/S-147-esp32-real-hardware` from `develop`. Title `feat(firmware): ...` or `chore(firmware): ...` [Confirm which type applies once a fix exists]. `Closes #309`.
- If no code changes are needed, the only PR is this spec and the status records. Tick "Tests added or updated" only if tests were actually added.
- Co-author prinz-assists only, as in earlier stories.
