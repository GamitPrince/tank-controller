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

## Bench results

23 and 24 Dec 2026, on the real board, with the test broker of `firmware/bench/`. Every received message was decoded with the backend's own decoder and checked for gaps by boot ID and sequence number.

| Test | Result |
|---|---|
| Sending the stored log (criterion 1) | 255,395 records from 382 restarts, all decoded, on the device's own topic, none missing, none repeated, oldest first |
| Broker stopped for 5 minutes (criterion 2) | Sending started again by itself, nothing missing |
| Cable unplugged for 5 min 53 s (criterion 2) | Connected again 1.2 s after the link came back. Nothing missing, none repeated |
| Reset while the broker was off (criterion 3) | Every record from before the reset arrived. After resets, 111 records were sent twice, which is allowed |
| Clock not set (criterion 4) | "the clock is not set yet" logged once, nothing sent |
| No broker address (criterion 4) | "no broker set: records are logged, none sent", 30 scans in 30 s |
| No certificates (criterion 4) | "device certificates not usable (-2): none loaded", nothing sent, scans go on |
| Scanning (criterion 5) | No skipped scans and no errors in any run, also during both outages |
| Backlog speed (criterion 6) | 142 ms for a message of five records at first, about 4 ms with `TCP_NODELAY` (S-164). After the cable test about 350 records went out in 0.3 s |

The records carry flagged qualities, not plant values: the application does not read the real inputs yet.

**Seen, not explained:** the board's Ethernet link also dropped outside the planned test, for about 4 minutes and for 3 seconds. It recovered by itself and nothing was lost.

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
