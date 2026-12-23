# S-169: Send the flash log to the broker from the application

**Story ID:** S-169
**GitHub issue:** #361 (labels `story`, `firmware`)
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1. Outbound monitoring data only, no subscribe. No control, no actuation, no new signal. Nothing under `firmware/src/safety/` is touched.
**Review flags:** one approval from a non-author collaborator. No `safety` label. `interfaces/` is not changed.

---

## Goal

The real FRDM sends the records in its flash log to a test broker, and after an outage sends what it missed, without a reset.

Split from [S-164](S-164-frdm-mqtt-tls.md) by the tech lead on 23 Dec 2026 to keep each pull request small. S-164 brings the connection itself, and this story uses it. The background and the decisions are in its spec: numbers 4 and 6 to 8 are carried out here.

---

## Decisions made in this story

1. Scanning and logging start first. The uplink starts after them, and only once the device key and certificates are usable and a broker is set.
2. The application takes any sending function (`tank_app_start_uplink`), so the choice of path is tested without a network.
3. The UART link to the ESP32 is not started on the FRDM. Its code and tests stay (S-161).

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/src/app/tank_app.c`, `.h` | Start an uplink with a given sending function |
| `firmware/app/src/main.c` | Start the MQTT uplink when everything it needs is there |
| `firmware/tests/app_tank_app/` | Tests for both |
| `firmware/bench/README.md` | The bench steps for sending and for outages |
| `AGENTS.md` | Section 10: what is now done |
| `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` | Updated in the same PR |

---

## Interfaces touched

None in `interfaces/`.

---

## Acceptance criteria

1. Bench: records from the real FRDM arrive on its own topic and decode without errors.
2. **Outage:** the broker is stopped for 5 minutes, then the cable is unplugged for 5 minutes. Each time, sending starts again by itself and every record of the outage arrives, oldest first. None is missing by boot ID and sequence number; repeats are allowed and counted.
3. A reset during an outage loses no logged record.
4. Before the clock is set, and with missing certificates or no broker address, nothing is sent, the reason is logged once, and scanning goes on.
5. No skipped scans and no scan or append errors in any test.
6. The rate at which a backlog is sent is recorded, and is well above one record a second.
7. CI passes with the 80 % coverage gate. No key, certificate, device ID or address is in the repository or the PR.

---

## Test plan

1. `native_sim` with ztest: another path gets what was logged before it started; scans go on while it fails; an uplink starts once and only on a running application.
2. Bench, with the Mosquitto setup of S-164. A script on the PC checks the received records for gaps.

---

## Out of scope

As in S-164: AWS IoT Core, hardware key protection, WebSocket, the stuck first message (S-168), real plant values, and an item that can never be encoded.

---

## Open questions

None. The time server question is in S-164.

---

## PR checklist notes

- Title: `feat(firmware): send the flash log to the broker (S-169)`
- Branch: `feature/S-169-frdm-mqtt-wiring`, opened after S-164 is merged.
