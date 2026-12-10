# S-150: ESP32 NVS provisioning mechanism

- Story ID: S-150 (issue #315). Type: story. Priority: Must (unblocks S-149 and all future ESP32 bench work). Points: [Confirm] (3–5, depending on approach chosen).
- Component: firmware (`esp32/`, build toolchain). Review flags: one collaborator other than the author (`prinz-assists` as QA owner). No safety path touched; no EE approval gate.

## Goal

Build a working mechanism to provision the ESP32-S3 with per-device credentials at the NVS partition (0x9000, 64 KB): device ID, Wi-Fi SSID/password, MQTT broker endpoint, root CA PEM, client certificate PEM, and client private key PEM. The `esp32/app` application must boot successfully, read all keys from the NVS namespace `tank`, join Wi-Fi, connect to AWS IoT Core over mutual TLS, and be ready to receive a batch from the FRDM over the UART link.

This unblocks S-149 (end-to-end bench run): S-149's acceptance criteria all depend on the app being able to load credentials and boot into Wi-Fi/MQTT.

## Phase check

Phase 1: sense, transmit, see. Provisioning is infrastructure; no control, no actuation, no new sensors. Phase check passes.

## Component(s)

- `esp32/app/` (the application that reads NVS on boot).
- Build toolchain: either a Python script using esp-idf's NVS APIs, or build-time embedding, or a corrected CSV format for `nvs_partition_gen.py`.
- Provisioning binary or build artifact: the credentials written to NVS at offset 0x9000.

## Decisions already made

- ADR-0005: per-device key made on the board and never leaves it; the QR code carries only the device ID; no secrets in the public repo.
- ADR-0006: ESP-IDF, C, Unity tests; thin wrappers over Wi-Fi/modem/TLS/MQTT excluded from the 80% gate and covered by recorded bench tests (so provisioning wrappers are allowed; the provisioning mechanism itself may not carry a gate).
- S-148: `esp32/app` is built; it reads NVS on boot and exits cleanly if the `tank` namespace is empty or incomplete.
- S-147: AWS IoT Core account (free trial, region ap-southeast-2) has an active device certificate (a8298cac...) and a scoped policy `tank-device-PoC-001` that allows Connect as `device-PoC-001` and Publish to `tank/device-PoC-001/records`. Credentials are stored outside the repo at `C:\Users\ENWS04 H\esp32-certs` (Windows bench machine).

## Problem summary

The standard ESP-IDF `nvs_partition_gen.py` tool (used to generate a provisioning binary from a CSV) does not correctly embed or resolve PEM certificate file content when using `file` encoding in the CSV. When the tool is run on Windows with absolute file paths in the CSV, the generated binary is empty of the credential data, despite successful flash to the ESP32 at offset 0x9000. The app boots, checks NVS, finds the namespace empty, and exits with "not provisioned".

**Workarounds attempted (all failed):**
1. Using `file` encoding in CSV with absolute Windows paths: NVS remains empty.
2. Using `file` encoding with forward-slash POSIX paths: NVS remains empty.
3. Embedding PEM content directly in CSV as escaped strings: CSV parser breaks on embedded newlines in PEM.
4. Erasing the NVS partition before flashing the binary: app still finds it empty.

The root cause is likely that the tool's file-path resolution does not work correctly on this Windows system, or the tool expects paths in a different format than what was provided.

## Files to create or change

- `docs/stories/S-150-esp32-nvs-provisioning.md`: this spec.
- `esp32/app/provision.py` (or similar): the provisioning script (option 1 below), if chosen. Reads credentials from `.env`, writes them to an NVS binary, and flashes it to the board. Used as part of the build or as a manual step before bench testing.
- `esp32/app/.env.example`: already exists (from S-148); ensure it documents all required keys.
- `PROJECT-STATUS.md` and `docs/stories/README.md`: updated at the end of the story.

## Interfaces touched

- NVS partition at 0x9000 (64 KB): `tank` namespace with keys `device_id`, `wifi_ssid`, `wifi_pass`, `mqtt_uri`, `root_ca`, `client_crt`, `client_key` (all string-type, some carrying multi-line PEM content).
- No change to the CBOR schema, link protocol, MQTT topic, or any external interface.
- No backend or dashboard change.

## Acceptance criteria

1. A provisioning mechanism is built and documented (spec + implementation, depending on the approach chosen).
2. The mechanism produces an NVS binary that, when flashed to offset 0x9000, allows the `esp32/app` application to boot successfully, read all seven credential keys from the `tank` namespace, and log them or use them for Wi-Fi/MQTT setup.
3. When the app reads the credentials, it logs the device ID and the MQTT topic it will publish to, confirming that provisioning is complete (criterion 3 of S-149).
4. The mechanism is documented in `esp32/app/README.md` or as a separate `PROVISIONING.md` file, with instructions for a bench operator to create and flash the credentials on Windows (the bench machine).
5. No secrets (Wi-Fi password, private key, certificate private material) appear in the repo, in a committed log, or in a PR.
6. The host tests in `esp32/tests/` are unchanged (no provisioning logic is new to the components; the app composition wiring it is in S-148 and unchanged here).

## Test plan

- **Build/manual:** generate a provisioning binary from the `.env` credentials, flash it to a clean board via esptool, observe the app boot and log the device ID and MQTT topic, then confirm it stays running (ready for the UART link input from S-149).
- **Bench (after approval):** once provisioning works, run S-149's acceptance test (FRDM batch end to end), which depends on the app being Wi-Fi/MQTT-ready.
- **Host regression:** `bash scripts/ci/run-component.sh esp32` must still pass unchanged.

## Out of scope

- 4G/PPP failover (deferred; no antenna or SIM).
- Secure boot and flash encryption on site units (ADR-0006: site units only, later).
- Cognito, Terraform, S3 or any cloud service beyond the already-approved IoT Core account.
- Changes to `esp32/app/` application logic (S-148) — only provisioning mechanism.
- Any change to `pr-policy.yml`, CODEOWNERS, or safety paths.
- Phase 2 features.
- Hardware schematics and hardware review records (never in this public repo).

## Open questions

- **[Confirm] 1 — Approach.** Three options (resolved by tech lead):
  - **(a) Python script using esp-idf NVS API:** A `provision.py` script reads `.env`, uses esp-idf's internal NVS tools (nvs_structs, the partition generator's NVS write logic) to build the binary, and flashes it via esptool. Portable, self-contained, debuggable. **Most likely** given the tool's Windows path-resolution issue.
  - **(b) Build-time embedding:** Compile credentials into the firmware image at build time (CMake reads `.env`, generates a C header with the credential strings, firmware includes and uses them). Fast, no provisioning step. **Not for production** (secrets in the binary), but OK for bench/PoC.
  - **(c) Corrected CSV format:** Rewrite the CSV to work around the file-path resolution issue (e.g., use different path syntax, embed PEM content differently, or patch `nvs_partition_gen.py`). **Least likely** if the tool's Windows support is fundamentally broken.
- **[Confirm] 2 — Where the provisioning step runs.** Build CI, bench machine, or manually before each test? (Likely: bench machine, since `.env` holds Wi-Fi creds that vary by site.)
- **[Confirm] 3 — Points estimate** once the approach is settled.

## PR checklist notes

- Branch `feature/S-150-esp32-nvs-provisioning` from `develop`. Title `feat(firmware): build ESP32 NVS provisioning mechanism (S-150)`. `Closes #315`.
- All 7 checklist items ticked honestly; tick "Tests added or updated" only if new tests are added.
- No `safety` label (no safety path touched). ESP32 PRs use the `firmware` title scope.
- Co-author `prinz-assists` only.
