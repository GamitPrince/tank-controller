# S-149: FRDM → ESP32 → IoT Core end-to-end bench bring-up

- Story ID: S-149. Issues: #313 carried the spec (PR #314, merged); the open story issue for the bench run and this PR is **#321**. Type: story. Priority: Must (first real end-to-end proof of the full uplink path). Points: 3 (bench integration, no new repo logic expected; more only if a fix is forced).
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

**Status 2026-12-11:** S-150 (#316) delivered `esp32/app/provision.py` to lift this, but the pre-bench verification below found three mismatches between that script and the firmware that mean the script as merged still cannot provision the board. The blocker therefore stands; see "Findings that affect the bench run" (finding 1).

**Original text (2026-12-10).** **S-149 bench run is blocked on ESP32 NVS provisioning.** The `esp32/app` application expects per-device credentials (device ID, Wi-Fi SSID/password, MQTT endpoint, PEM certificates) in the NVS namespace `tank` at boot. The standard ESP-IDF `nvs_partition_gen.py` tool (used to create a provisioning binary from a CSV) does not correctly embed or resolve PEM file content when using `file` encoding in the CSV. The provisioning binary is generated and flashed to the correct offset (0x9000), but the NVS namespace remains empty on the device, and the app exits with "not provisioned".

**Root cause likely:** the `file` encoding in `nvs_partition_gen.py` expects file paths to be resolved at binary-generation time, but the paths are not being correctly resolved by the tool on this system, resulting in an empty NVS binary despite successful flash.

**Impact:** The app boots, reads NVS, finds no provisioning, and exits without attempting Wi-Fi or MQTT. This prevents the bench test from running.

**Workarounds attempted:**
1. Using `file` encoding in CSV with absolute paths: NVS remains empty.
2. Embedding PEM content directly in CSV as escaped strings: CSV parser breaks on embedded newlines in PEM.
3. Erasing NVS partition before flashing provisioning: app reinitializes NVS and still finds it empty.

**Resolution path:** A follow-up story should build a provisioning mechanism that works: either a Python script using esp-idf's NVS Python API, a modified CSV format, or credentials embedded at build time for bench. This unblocks S-149 and all future ESP32 bench work.

## Open questions
All settled by the tech lead on 2026-12-10, before the bench run. NVS provisioning became a blocker during implementation.

- **[Confirm] A — issue number. Resolved:** #313 for the spec, #321 for the bench-run story this PR closes.
- **[Confirm] B — FRDM side. Resolved:** the FRDM-MCXN947 is already flashed with `firmware/app` and producing/forwarding batches on real hardware, so S-149 is a clean end-to-end run and does not cover FRDM bring-up (that stays its own concern if a defect surfaces).
- **[Confirm] C — points. Resolved: 3.**
- Tech-lead alert: this story reaches the **AWS IoT Core** step and was flagged to and approved by the tech lead before the bench run (standing rule). The S-147 account, active cert and scoped policy are reused; no new cloud account or paid service.

## PR checklist notes
- Branch `feature/S-149-esp32-frdm-end-to-end` from `develop`. Title `docs(docs): record the FRDM→ESP32 end-to-end bring-up result (S-149)` if docs-only, or `fix(firmware): ...` if a bench fix is included. `Closes #[issue]`.
- All 7 checklist items ticked honestly; tick "Tests added or updated" only if tests were actually added.
- No `safety` label (no safety path touched). ESP32 PRs use the `firmware` title scope (`pr-policy` has no `esp32` scope); a docs-only PR uses `docs(docs)`.
- Co-author `prinz-assists` only.

## Pre-bench verification (2026-12-11, this PR)

Everything that can be proved without touching the boards, a real certificate or a cloud account was run first, so the tech lead's bench session starts from a known state. No hardware was touched and no AWS call was made in this PR.

1. **Blockers cleared in `develop`.** NVS provisioning (S-150, #316), the FRDM→ESP32 link UART and flash-log chosen nodes (S-153, #323) and the FRDM sensor-overlay fix (S-154, #325) are all merged; this branch is cut from that `develop`.
2. **The merged whole-app FRDM build works.** `west build -p always -b frdm_mcxn947/mcxn947/cpu0 firmware/app` configures, compiles and links with Zephyr 4.5.0 (FLASH 54,076 B of 2 MB, RAM 43,464 B of 320 KB). In the generated devicetree, `tank,esp32-uart = &flexcomm2_lpuart2` and `tank,log-partition = &storage_partition` both resolve in `chosen`, the six `maxim,max31865` nodes resolve on `flexcomm1_lpspi1` with their six GPIO chip selects, and the 15 `tank,digital-inputs` children resolve. `native_sim/native/64` still builds and links.
3. **The ESP32 host logic is green, unchanged.** `scripts/ci/run-component.sh esp32`: 4 suites pass, line coverage 93.4% (155/166) against the 80% gate.
4. **The publish path was read end to end in the merged code** (`esp32/app/main/main.c`, `esp32/components/iot-glue/iot_glue_espidf.c`, `publisher`, `link_endpoint`): the topic is built from the ESP32's own NVS `device_id`, the publish is QoS 1, and `tank_link_endpoint_confirm` (DELIVERED) runs only from the PUBACK callback. Nothing subscribes; nothing is sent to the FRDM but DELIVERED. Send-only holds.

## Findings that affect the bench run

These were found by reading and running the merged code, not on hardware. Each is a separate story if it needs a fix (this story changes no code, per "Files to create or change").

1. **`esp32/app/provision.py` cannot provision the board as merged (bench blocker, verified).** Three mismatches against `esp32/components/iot-glue/iot_glue_espidf.c`, which reads NVS namespace `tank`, keys `device_id`, `wifi_ssid`, `wifi_pass`, `mqtt_uri`, `root_ca`, `client_crt`, `client_key`:
   - **`.env` key names.** The script reads `DEVICE_ID`, `WIFI_SSID`, `WIFI_PASSWORD`, `MQTT_BROKER_URL`, `AWS_IOT_CA_CERT_PATH`, `AWS_IOT_CERT_PATH`, `AWS_IOT_KEY_PATH`; `esp32/app/env.example` and `README.md` document `TANK_DEVICE_ID`, `TANK_WIFI_SSID`, `TANK_WIFI_PASS`, `TANK_MQTT_URI`, `TANK_ROOT_CA_FILE`, `TANK_CLIENT_CRT_FILE`, `TANK_CLIENT_KEY_FILE`. Reproduced with a `.env` written from `env.example` (no secrets, placeholder values): the script stops at `Error: Missing AWS_IOT_CA_CERT_PATH in .env`.
   - **NVS key names.** Even with the script's own `.env` names, it writes `wifi_password` and `mqtt_broker_url`, while the firmware asks for `wifi_pass` and `mqtt_uri`, so `load_all` fails with "provisioning key 'wifi_pass' is missing" and the board reports "not provisioned".
   - **PEM content.** The script writes each PEM into the CSV with every newline replaced by the two characters `\n` and does not quote the value, so NVS holds a single line containing literal backslash-n (and a value with a comma would split the CSV row). The firmware passes that string straight to mbedTLS, which will not parse it.
   Fixing the script is its own story (no hardware needed, host-verifiable: generate the binary with `--only-generate` and dump it back). **Until it is fixed, criteria 2 to 7 cannot start.**
2. **The FRDM produces real batches but no real sensor values yet.** S-154's overlay describes the pins, and `firmware/app` builds with them, but no driver glue reads them: the digital-input, PT100 and 4-20 mA modules are fed from generated configuration tables only (`PROJECT-STATUS.md`, S-154: "No firmware code reads the inputs on the real board yet"). So the bench run proves the record, link, publish, PUBACK and DELIVERED path with records whose signals carry a flagged quality, not plant readings. That is the correct Phase 1 behaviour (a failed or unread sensor is flagged, never substituted, AGENTS.md section 7) and it is enough for criteria 3 to 6 — but criterion 4 must be read as "the CBOR decodes to the records the FRDM sent", not as "the values are real measurements".
3. **The 4-20 mA inputs are not in the board overlay.** S-154 deliberately left the AD4111 node out ("a later story"), so the radar and pressure loop signals have no bus on the real board. Expect them flagged in every bench record.
4. **The record's device ID is not the topic's device ID.** `firmware/src/app/device_id.c` derives the FRDM's record device ID from `hwinfo_get_device_id` (the MCU UID, as lowercase hex), while the ESP32 publishes to `tank/{device_id}/records` using its own provisioned `device_id` (`device-PoC-001`, which is what the IoT policy allows). Both are correct for this story — the topic is what IoT Core authorises, the record field is what the backend's ownership map keys on (S-074) — but the two strings will differ in the bench log, and reconciling them (claiming the FRDM UID as `device-PoC-001`, S-119) is backend/claim work, not this story's.

## Bench procedure (tech lead)

Hardware, certificate and cloud steps only; nothing here was run in this PR. Prerequisite: finding 1 fixed, so the board provisions. Keep every log, certificate and private key **outside the repository**; paste only the non-sensitive summary below.

1. **Provision.** Fill `esp32/app/.env` from `env.example` (git-ignored). PEM files live outside the repo. `python provision.py --only-generate`, confirm the binary holds all seven keys, then `python provision.py --port COM6`.
2. **Flash the ESP32.** Unplug the 3V3 wire to the FRDM before USB flashing (`esp32/app/README.md`). `idf.py set-target esp32s3 && idf.py build && idf.py -p COM6 flash monitor`. Expect `provisioned as 'device-PoC-001'` and `publishing to tank/device-PoC-001/records`.
3. **Flash the FRDM.** Build `firmware/app` for `frdm_mcxn947/mcxn947/cpu0` (the build verified above) and flash it. Capture the LPUART4 console.
4. **Reconnect the link.** Four wires per the S-148 table (3V3, GND, ESP32 GPIO4→FRDM D0, FRDM D1→ESP32 GPIO5). Power the FRDM only.
5. **Happy path (criteria 3 and 4).** Subscribe to `tank/device-PoC-001/records` in the IoT Core MQTT test client. Watch one batch leave the FRDM, appear in the ESP32 log as one QoS 1 publish, PUBACK, and DELIVERED back; record the batch sequence number, the broker-side message and its round-trip time, and decode the broker-side CBOR independently (`backend/tests/fixtures/` has a worked example of the batch layout).
6. **Broker-outage replay (criterion 5).** With the FRDM producing, drop the AP or stop the subscription for at least a minute. Confirm confirmations stop, the FRDM keeps its backlog, and on recovery the backlog replays oldest-first with no gap and no duplicate beyond what S-070 de-dupes.
7. **Invalid-certificate rejection (criterion 6).** Re-provision with a wrong or absent client certificate on a scratch NVS, boot, and confirm the broker rejects the TLS handshake, the log says so plainly, and the board neither publishes nor retries forever. Restore the real provisioning afterwards.
8. **Bad provisioning (criterion 7).** Boot with a missing key and with a wrong Wi-Fi password; confirm each is reported and bounded (the Wi-Fi retry limit is 10).
9. **Write the result** into the template below, in this spec, and file the logs privately.

## Acceptance-criteria checklist

| # | Criterion | Status after this PR |
| --- | --- | --- |
| 1 | Both boards boot from flashed images, logs captured | **Pending bench.** The FRDM image is proved to configure, build and link for `frdm_mcxn947/mcxn947/cpu0`; flashing and booting are bench steps |
| 2 | ESP32 loads NVS provisioning, joins Wi-Fi, opens MQTT-TLS; no secret in an image or the repo | **Blocked** by finding 1 (provisioning script), then bench. No secret is in the repo: `.env`, `*.pem`, `*.key` and `provisioning.bin` are git-ignored and none is committed here. Note `*.pem` does not match a `...pem.crt` name, so keep the certificate files outside the repository as `README.md` says, rather than relying on `.gitignore` |
| 3 | FRDM batch → one QoS 1 publish → PUBACK → DELIVERED → backlog advances | **Pending bench.** The code path was read end to end and the host suites for it pass (93.4%); the real run is a bench step |
| 4 | Broker-side message observed independently and its CBOR decoded | **Pending bench.** Read with finding 2: the records are real, their signal values are flagged, not measured |
| 5 | Broker-outage replay, oldest-first, no gaps or duplicates | **Pending bench** |
| 6 | Invalid-certificate connection rejected and reported, never publishes | **Pending bench** (needs a real broker and a real certificate) |
| 7 | Missing or invalid provisioning reported and bounded | **Pending bench.** The bound exists in code (10 Wi-Fi retries, "not provisioned" and per-key errors); unproven on silicon |
| 8 | No secret in the repo, a committed log or the PR | **Met in this PR.** No log, certificate, key, endpoint or SSID is added; the findings above name no network identifier |
| 9 | Every failure written up with symptom, cause, status | **In progress.** Four findings above; the bench run adds its own |
| 10 | 4G failover stays deferred | **Met.** Untouched; no antenna or SIM |

## Bench results (12 Dec 2026)

```
Bench date / operator: 2026-12-12 / tech lead session (remote agent)
Boards: FRDM-MCXN947 (S-131 real sensor overlay), ESP32-S3 + A7672S (COM6)
FRDM image: firmware/app @ 41d10b597304, board frdm_mcxn947/mcxn947/cpu0
ESP32 image: esp32/app (S-148 merged), ESP-IDF v6.1.1

1 Boot: FRDM [pass] ESP32 [pass]
  Both booted from flashed images on real hardware. ESP32 booted, Wi-Fi joined, MQTT 
  TLS connected. FRDM booted but app did not produce output after boot (see finding 2).

2 Provisioning loaded, Wi-Fi joined, MQTT-TLS connected: [pass]
  ESP32 loaded NVS provisioning (device-PoC-001) and all 7 keys successfully. Joined
  the bench Wi-Fi and took a DHCP address. Opened MQTT-TLS session to the broker
  endpoint. Root CA mismatch fixed (see finding 1): changed from AmazonRootCA3 to
  AmazonRootCA1 to match the RSA certificate's signature; TLS handshake succeeded on
  the second attempt. The SSID, the address and the endpoint are in the private bench
  log, not here (S-157).

3 Happy path: [blocked — FRDM not producing batches]
  FRDM booted multiple times but app never started. No batch produced. ESP32 remained
  connected to broker but had no records to publish (esp32 log: "records 0 published 0").

4 Broker-side message observed: [blocked on criterion 3]
  MQTT subscription to tank/device-PoC-001/records was active but no message arrived.

5 Outage replay: [blocked on criterion 3]

6 Invalid certificate: [blocked on criterion 3]

7 Bad provisioning: [blocked on criterion 3]

8 Secrets: [confirm]
  No endpoint, password, certificate, private key, or SSID in the repo. All certificates
  and keys stayed in private session folder outside the repository per AGENTS.md.

9 Failures found:
   a) TLS handshake returning -0x2700 (mbedtls cert verification failure)
      Cause: Root CA mismatch. Certificate was RSA-based (signed by AmazonRootCA1) but
      provisioning used AmazonRootCA3 (ECDSA). Root CA must match the cert's signature 
      algorithm.
      Fix: Changed TANK_ROOT_CA_FILE in .env to AmazonRootCA1; TLS handshake succeeded.
   
   b) FRDM booted but app never started, console silent after boot
      Symptom: LPUART4 console shows "*** Booting Zephyr OS ***" at multiple timestamps
      but zero app output. Booted 4+ times with no console output after boot message.
      Cause: The symptom is not a fault. `firmware/app` prints nothing by design:
      `firmware/app/prj.conf` never enables `CONFIG_LOG`, and there is no `LOG_*` or
      `printk` call anywhere in `firmware/app/` or `firmware/src/app/` — `tank_app.c`,
      which boots the inputs, the flash log and the scan thread, is entirely silent.
      Only `measurement/clock.c` and `measurement/health.c` contain log statements,
      and with `CONFIG_LOG` off those emit nothing either. Silence after the kernel's
      boot banner is therefore the expected output of this image whether the
      application is running correctly or not. The watchdog theory is also ruled out:
      the build sets no `CONFIG_WDT_*` at all.
      Status: This finding carries no information about the FRDM's state and must not
      be read as a bring-up defect (recorded under S-157). The real signal from the
      bench is finding (c): nothing reached the ESP32 over the link. S-158 gives
      `firmware/app` log output so the next run can see what it is doing.

   c) ESP32 connected to the broker but received no record over the UART link
      Symptom: ESP32 log "records 0 published 0" for the whole session, with the MQTT
      session up and the topic subscribed broker-side.
      Cause: Open. Whether the FRDM produced batches at all, produced them and failed
      to send, or sent them into a mis-wired or mis-configured LPUART2 is unknown,
      because the FRDM could not report it (finding b).
      Status: Blocked on S-158. Re-run criteria 3 to 7 once the FRDM can log.

10 4G: not exercised (no antenna, no SIM)
```
