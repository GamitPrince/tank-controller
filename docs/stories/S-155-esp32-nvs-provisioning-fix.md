# S-155: Fix ESP32 NVS provisioning script

> Renumbered from S-151 (S-157): S-151 was already taken by the FRDM watchdog and
> clock-sync story, so this one became S-155 (issue #328, PR #329). The file was
> renamed to match. The PEM fix landed here with the wrong CSV columns and was
> corrected in S-156 (PR #331) — see the `CHANGELOG.md` entries for both.

**Goal**

S-150 added `esp32/app/provision.py` to write per-device NVS provisioning from a `.env` file, but S-149 identified three defects that prevent the board from loading the provisioning at boot. Fix all three so the board reads the provisioned credentials and connects to MQTT.

**Phase check**

Phase 1: read-only. The provisioning script writes to NVS only; it does not control devices or change safety state.

**Components**

- `esp32/app/provision.py` (Python provisioning script)
- `esp32/app/env.example` (documentation)
- `esp32/app/README.md` (documentation)

**Review flags**

One approval from a collaborator other than the author (not EE-specific).

**Decisions already made**

- S-150: `provision.py` writes NVS namespace `tank` from a `.env` file, using the ESP-IDF's `nvs_partition_gen.py` tool (ADR-0004 decision 9, ADR-0006 decision 2).
- S-149: Bench-tested the script and identified three defects that block the FRDM-to-ESP32-to-IoT Core bench run (documented in `docs/stories/S-149-esp32-frdm-end-to-end.md`, section "Findings that affect the bench run").
- Firmware reads NVS namespace `tank` with keys: `device_id`, `wifi_ssid`, `wifi_pass`, `mqtt_uri`, `root_ca`, `client_crt`, `client_key` (`esp32/components/iot-glue/iot_glue_espidf.c:load_all()`).

**Files to create or change**

- `esp32/app/provision.py` — fix three defects (env key names, NVS key names, PEM encoding)
- `esp32/app/env.example` — no change (already documents `TANK_*` names)
- `esp32/app/README.md` — no change (already documents correct NVS keys on line 52)
- `CHANGELOG.md` — add entry
- `PROJECT-STATUS.md` — update S-155 row
- `docs/stories/README.md` — update S-155 row

**Interfaces touched**

None. NVS is internal to the board; no protocol or API change.

**Acceptance criteria**

1. `.env` key names match documentation: `TANK_DEVICE_ID`, `TANK_WIFI_SSID`, `TANK_WIFI_PASS`, `TANK_MQTT_URI`, `TANK_ROOT_CA_FILE`, `TANK_CLIENT_CRT_FILE`, `TANK_CLIENT_KEY_FILE`.
2. NVS key names in the written binary match firmware expectations: `device_id`, `wifi_ssid`, `wifi_pass`, `mqtt_uri`, `root_ca`, `client_crt`, `client_key`.
3. PEM content (CA cert, client cert, client key) is written to NVS as byte-exact copies of the source files, with newlines and structure preserved (mbedTLS can parse them).
4. `python provision.py --only-generate` produces a binary at `esp32/app/provisioning.bin` that can be inspected and verified to hold all seven keys and their values.
5. No secrets (device IDs, certificates, keys, Wi-Fi credentials) are added to the repository.

**Test plan**

Host-only (no board, no flashing):
1. Create a placeholder `.env` file with the documented `TANK_*` key names and dummy values (non-secret device ID, non-secret MQTT endpoint, placeholder PEM file paths).
2. Create placeholder PEM files with valid structure (readable by `openssl` or similar) but no real certificates.
3. Run `python provision.py --only-generate` and verify it succeeds without errors about missing keys.
4. Dump the resulting `provisioning.bin` using the ESP-IDF's `nvs_partition_gen.py` read tool or a provided command and verify:
   - All seven keys exist in namespace `tank`.
   - Key names are `device_id`, `wifi_ssid`, `wifi_pass`, `mqtt_uri`, `root_ca`, `client_crt`, `client_key`.
   - String values (device ID, SSID, password, MQTT URI) are readable and match the input.
   - PEM values are readable and byte-identical to the placeholder PEM files (not mangled by CSV encoding or newline replacement).
5. Document the host test command (e.g., `python esp32/app/provision.py --help` or the nvs dump command) so reviewers can verify the fix themselves.

**Out of scope**

- Flashing to a board.
- Testing Wi-Fi or MQTT connection (the bench run is the user's step).
- Touching any other provisioning paths or hardware setup.

**Open questions**

None. S-149 clearly identified the three defects.

**PR checklist notes**

1. All 7 items ticked honestly.
2. Title: `fix(firmware): correct ESP32 NVS provisioning key names and PEM encoding (S-155)`.
3. `Closes #N` (where N is the GitHub story issue, to be opened before PR).
4. Co-authored with `prinz-assists` (memory: `git-coauthor-prinz-assists`).
5. No attribution trailer (memory: `no-claude-coauthor-trailer`).
6. Test command(s) documented as evidence in a code comment or in the PR description.
