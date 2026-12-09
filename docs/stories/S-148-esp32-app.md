# S-148: Build the real esp32/app ESP-IDF application

- Story ID: S-148 (issue #311). Type: story. Priority: Must (the in-repo ESP32 application S-147 deferred). Points: 5.
- Component: firmware (`esp32/`, ESP-IDF). Review flags: one collaborator other than the author (`prinz-assists` as QA owner). **No safety path touched**, so no EE approval gate; the EE is needed only for bench hardware access.

## Goal
Build the real `esp32/app/` ESP-IDF application for the ESP32-S3 + A7672S board — the in-repo firmware S-147 deliberately did not write (S-147 only proved connectivity with Espressif's example run outside the repo). The application wires the already host-tested S-121 components (`iot-glue` provisioning/Wi-Fi/4G/MQTT-TLS logic, `publisher` batch publisher, `link_endpoint` FRDM UART) and the shared link library (`shared/link-protocol/`) into one ESP-IDF project that drives the real S-064 flow: receive a batch over the FRDM-to-ESP32 UART link, publish it as one MQTT message to `tank/{device_id}/records` at QoS 1, and confirm to the FRDM only after the broker PUBACK.

## Phase check
Phase 1: sense, transmit, see. The ESP32 only forwards records the FRDM already produced; it holds no data of its own (ADR-0004 decision 3). Send-only: the device publishes, nothing is commanded back (AGENTS.md section 1). No control, no actuation, no new sensors, nothing routed to or from the hardwired safety chain. The only frame this side writes to the FRDM is DELIVERED (a sequence number, S-043). Phase check passes.

## Component(s)
- New: `esp32/app/` — the ESP-IDF application (project `CMakeLists.txt`, `main/`, `sdkconfig.defaults`, target esp32s3).
- New: component `CMakeLists.txt` for `esp32/components/iot-glue`, `esp32/components/publisher`, `esp32/components/link_endpoint`, and a component wrapper for `shared/link-protocol/`, so ESP-IDF can build them. These add the build metadata only; they must not change the existing C sources or their public headers.
- New (guarded): the ESP-IDF thin wrappers the headers already reserve — Wi-Fi/4G/TLS/MQTT bring-up, NVS load of the device ID and certificate, the UART reader for the link — compiled only when `TANK_IOT_ESPIDF` is defined.
- Unchanged: `esp32/tests/` host tests and `esp32/ci.sh`; `shared/link-protocol/` sources; the existing component `.c`/`.h` logic.
- Board: ESP32-S3 + A7672S (ADR-0002, ADR-0004 decision 2). On COM6 at the bench; ESP-IDF v6.1.1 at `C:\esp\v6.1.1\esp-idf`, tools on a space-free `IDF_TOOLS_PATH` (`C:\esp\tools`), per the S-147 toolchain note.

## Decisions already made
- ADR-0004 decision 1: no separate gateway — the FRDM collects and the ESP32 only helps communicate.
- ADR-0004 decision 3: the ESP32 is the comms helper; the FRDM keeps the data and the buffer. The ESP32 holds no records beyond the one in flight.
- ADR-0004 decision 4: FRDM-to-ESP32 link is UART, using the shared framed protocol (`shared/link-protocol/`, ADR-0004 decision 5).
- ADR-0004 decision 7: MQTT over TLS, QoS 1, per-device certificate, outbound only (WebSocket on 443 if 8883 is blocked).
- ADR-0005: per-device key made on the board and never leaves it; the ESP32 has its own cert from our private CA; no secrets in the public repo.
- ADR-0006 decision 3: ESP-IDF, C, Unity host tests; the ESP-IDF wrappers stay behind `TANK_IOT_ESPIDF` and are excluded from the 80% gate, covered by the bench test instead.
- S-064: one MQTT message per batch on `tank/{device_id}/records`, confirmed back to the FRDM only after the broker PUBACK. The app must drive exactly this flow (`tank_publisher_on_record` → publish → `tank_publisher_on_puback` → `tank_link_endpoint_confirm`, via the publisher).
- S-121: the networking/MQTT-TLS/provisioning *logic* is host-tested; its ESP-IDF wrappers did not exist before this story.
- S-147 bench result: Wi-Fi join, mutual-TLS to AWS IoT Core and a QoS 1 publish with a broker PUBACK all succeeded with Espressif's example. The AWS free-trial account (region ap-southeast-2) has an active device certificate and the scoped policy `tank-device-PoC-001` (Connect as `device-PoC-001`, Publish to `tank/device-PoC-001/records` only).
- Broker: AWS IoT Core on the free-trial account (approved test environment, free tier). Endpoint, certificates, Wi-Fi SSID/password live in `.env` (git-ignored) and on the board in NVS; never in the repository.

## Files to create or change
- `docs/stories/S-148-esp32-app.md`: this spec.
- `esp32/app/CMakeLists.txt`: ESP-IDF project file (sets `EXTRA_COMPONENT_DIRS` to reach `esp32/components/` and the `shared/link-protocol/` wrapper, target esp32s3).
- `esp32/app/main/CMakeLists.txt`, `esp32/app/main/main.c`: `app_main()` that loads provisioning from NVS, brings up Wi-Fi + MQTT TLS, starts the UART reader, and runs the link→publisher→broker-ack loop.
- `esp32/app/sdkconfig.defaults`: esp32s3 target, partition table with an NVS partition for provisioning, MQTT/TLS and Wi-Fi defaults. No secrets.
- `esp32/app/partitions.csv`: a 64K NVS partition, because three PEM blobs do not fit the default 24K.
- `esp32/app/.env.example`: documents the required keys (endpoint, client id, SSID, cert paths) with placeholder values only. The real `.env` is git-ignored.
- `esp32/app/README.md`: the bench wiring table, the build command, how to write the provisioning into NVS, and how to flash and watch.
- `esp32/components/iot-glue/CMakeLists.txt`, `esp32/components/publisher/CMakeLists.txt`, `esp32/components/link_endpoint/CMakeLists.txt`: `idf_component_register` for each, plus the `shared/link-protocol/` component wrapper at `esp32/app/components/link_protocol/` ([Confirm] 1, resolved).
- Guarded ESP-IDF wrapper sources, as new `*_espidf.c`/`.h` files in the components they belong to: `iot-glue/iot_glue_espidf.{c,h}` (NVS provisioning, Wi-Fi, MQTT TLS, publish) and `link_endpoint/link_uart_espidf.{c,h}` (the UART transport). Their whole body is inside `#ifdef TANK_IOT_ESPIDF`, and the host test build never lists them, so coverage is unchanged.
- `esp32/ci.sh`: the clang-format check also covers `app/`, so the application's C is held to the same style. The esp32s3 build itself stays off CI ([Confirm] 2, resolved); no workflow file is touched, and `pr-policy.yml`, CODEOWNERS and safety paths are untouched.
- `.gitignore`: ensure `esp32/app/.env`, `esp32/app/build/`, `sdkconfig`, `sdkconfig.old` and any certificate material are ignored.
- `PROJECT-STATUS.md` and the `docs/stories/README.md` row: updated in this PR (Definition of Done, AGENTS.md section 8).

## Interfaces touched
- Link: the FRDM-to-ESP32 UART link (`shared/link-protocol/`, ADR-0004 decisions 4–5). Exercised and built for the target; **not changed**.
- Records: `interfaces/records.cddl` batch message (S-062). Exercised, not changed. cbor2/CBOR schema unchanged; cbor2 stays at 5.9.0 for all of Phase 1 (S-142).
- MQTT topic `tank/{device_id}/records` (ADR-0004 decision 6, decided layout).
- No backend, dashboard, FRDM-firmware or simulator change.

## Acceptance criteria
1. `esp32/app/` is a valid ESP-IDF project that configures and **builds** for target esp32s3 with ESP-IDF v6.1.1 (`idf.py set-target esp32s3 build`), linking the `iot-glue`, `publisher`, `link_endpoint` and shared link components.
2. The build-only esp32s3 build runs in CI (or is runnable by the documented command) and passes; `esp32/ci.sh` host tests still pass unchanged and the 80% line-coverage gate on `esp32/components/` is unaffected (the ESP-IDF wrappers are excluded by the `TANK_IOT_ESPIDF` guard).
3. `app_main()` loads the device ID and certificate from NVS (ADR-0005), brings up Wi-Fi from provisioned credentials, and opens an MQTT-over-TLS session to the configured IoT Core endpoint with the per-device certificate — no secret compiled into the image or committed.
4. The real S-064 flow is wired end to end in code: a RECORD arriving on the UART link is handed to the publisher, published as one QoS 1 MQTT message on `tank/{device_id}/records`, and the FRDM's DELIVERED is written **only after** the broker PUBACK is matched to that message id. A failed publish or a missing PUBACK is never confirmed.
5. Missing or invalid provisioning (no cert, no device ID, bad Wi-Fi credentials) is reported clearly in the serial log and does not silently retry forever or publish on a wrong topic.
6. No secret (Wi-Fi password, private key, certificate private material, endpoint if treated as sensitive) appears in the repo, in a committed log, or in the PR. `.env.example` carries placeholders only.
7. **Bench (after spec approval and once the FRDM is wired to the ESP32):** a real FRDM batch travels over the UART link, is published to AWS IoT Core, and the broker PUBACK drives the DELIVERED back to the FRDM. Serial logs and the broker-side record are captured and stored **outside** the public repo where they contain network identifiers.
8. 4G failover (ADR-0004 decision 8) and the invalid-certificate rejection case stay **deferred** (no antenna/SIM yet); the `tank_iot_failover_tick` logic is compiled and reachable but exercised on real 4G only in a later story.

## Test plan
- **Host regression (CI):** `bash scripts/ci/run-component.sh esp32` — the existing Unity host tests and the 80% gate pass unchanged, proving the app and its wrappers did not disturb the host-tested logic.
- **Build-only (CI/bench):** `idf.py set-target esp32s3 build` for `esp32/app/` completes without error.
- **Bench, real hardware (after approval):** flash the app to the board (COM6), capture serial logs, confirm Wi-Fi join + MQTT-TLS connect to IoT Core, then drive one real FRDM batch through the UART link and verify the broker PUBACK and the DELIVERED written back to the FRDM. Evidence stored outside the repo where it holds network identifiers.
- No new host-tested C logic is expected (the app is composition + guarded wrappers). If composition adds testable standard-C logic, it is covered under the 80% gate in this PR.

## Out of scope
- 4G/PPP failover and 2G backup (deferred until antenna and SIM are available).
- The invalid-certificate rejection bench case (deferred with the broker-reject testing).
- Broker-outage backlog replay as a bench test (the FRDM owns the backlog; verified in its own story).
- Secure boot and flash encryption on site units (ADR-0006: site units only, later).
- Cognito, Terraform, S3 or any cloud service beyond the already-approved IoT Core PoC.
- FRDM firmware, backend, dashboard and simulator code (only exercised, no changes).
- Any change to `pr-policy.yml`, CODEOWNERS, or safety paths.
- The cbor2 6.x upgrade (deferred to Phase 2, S-142).
- Hardware schematics and hardware review records (never in this public repo, AGENTS.md section 3).

## Open questions
All four were settled by the tech lead on 2026-12-09, before implementation.

- **[Confirm] 1 — shared link component location. Resolved: option (a).** `esp32/app/components/link_protocol/CMakeLists.txt` registers the sources in place from `shared/link-protocol/`; nothing is copied and nothing is added inside `shared/`, so the firmware job's view of that folder is untouched.
- **[Confirm] 2 — where the build-only esp32s3 build runs. Resolved: option (b).** The build command is documented in `esp32/app/README.md` and run on the bench; CI stays host-only so an ESP-IDF install is not added to every PR. Gating the esp32s3 build in CI is left as its own later story.
- **[Confirm] 3 — UART pins and parameters. Resolved** (bench wiring confirmed and connected 2026-12-09):

  | Wire | ESP32-S3 + A7672S | FRDM-MCXN947 |
  | --- | --- | --- |
  | Power | J6 pin 1 (3V3) | Arduino `3V3` |
  | Ground | J6 pin 41 (GND) | Arduino `GND` |
  | ESP32 → FRDM | J6 pin 7 (GPIO4, UART1 TX) | Arduino `D0` (P4_3, LPUART2 RX) |
  | FRDM → ESP32 | J6 pin 9 (GPIO5, UART1 RX) | Arduino `D1` (P4_2, LPUART2 TX) |

  115200 8-N-1, both ends 3.3 V, no level shifter, no hardware flow control. The FRDM pin mapping is read from the Zephyr board definition (`boards/nxp/frdm_mcxn947`): `arduino_serial` is `flexcomm2_lpuart2` on P4_2/P4_3, and the debug console is LPUART4 on P1_8/P1_9, which is left alone. The ESP32 pins avoid the A7672S modem (GPIO17/18 serial, GPIO19/20 USB, GPIO9/10/13/16 control), the USB console (GPIO43/44) and the strapping pins. The FRDM is the only board powered; the ESP32 board takes 3.3 V from it, so the A7672S (fed from `VIN`) stays off, which suits the deferred 4G.
- **[Confirm] 4 — points estimate. Resolved: 5 points** (new ESP-IDF project, four component registrations, two wrapper modules and the composition layer).

## PR checklist notes
- Branch `feature/S-148-esp32-app` from `develop`. Title `feat(firmware): build the esp32/app ESP-IDF application (S-148)`. `Closes #311`.
- All 7 checklist items ticked honestly; tick "Tests added or updated" only if host-tested logic was actually added.
- No `safety` label (no safety path touched). ESP32 PRs use the `firmware` title scope (`pr-policy` has no `esp32` scope).
- Co-author `prinz-assists` only. PR under ~300 changed lines; if the wrappers push it over, split the guarded ESP-IDF wrappers into a follow-up PR under a child story.
