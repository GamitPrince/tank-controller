# S-162: FRDM MQTT publisher logic

**Story ID:** S-162
**GitHub issue:** #348 (labels `story`, `firmware`)
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1. Sends existing records only: no control, no actuation, no new signal. Publish only, never subscribe. Nothing under `firmware/src/safety/` is touched.
**Review flags:** one approval from a non-author collaborator. No `safety` label.

---

## Goal

The FRDM can turn a batch from the flash log into one MQTT message on `tank/{device_id}/records` and mark it delivered only after the broker's PUBACK. The logic is tested on `native_sim` against a fake broker; it is not yet connected to a real one.

This is the first of three stories that replace the ESP32's role (S-161). Each is its own issue and PR:

| Story | Content |
|---|---|
| **S-162 (this one)** | Batch, topic, publish and PUBACK logic behind an injected transport |
| S-163 (proposed) | Device key made on the board, certificate request, certificate and CA loading (ADR-0005 decision 1) |
| S-164 (proposed) | Zephyr MQTT over TLS transport, wiring into `tank_app`, bench run against a local test broker |

A run against AWS IoT Core comes after these and is the tech lead's to do.

---

## Background

- `log_forwarder` already reads the flash log oldest first and calls an injected `tank_log_send_fn`. It acknowledges the items that function confirms and resends the rest. The publisher is a second implementation of that function, so the flash log, forwarder and uplink thread do not change.
- `uplink.c` (the dormant UART path) holds the code that packs up to five records into one CBOR array. The MQTT payload must be identical, because the backend decodes that format.
- `esp32/components/publisher/` holds the same topic rules. It depends on the UART link endpoint, so it cannot be reused directly.

---

## Decisions already made

1. Topic `tank/{device_id}/records`, QoS 1, up to five records a message, backlog oldest first (ADR-0004, 26 Nov 2026 amendment 4).
2. Ethernet only. During an outage records stay in the flash log and are sent on reconnect (ADR-0004, 23 Dec 2026 amendment 2).
3. The device ID is the MCU's factory unique ID (S-061), in both the record and the topic.
4. The UART path stays in the repository, dormant (ADR-0004, 23 Dec 2026 amendment 3).

## Decisions made in this story

1. Batch packing moves out of `uplink.c` into one shared module, so both paths produce the same bytes. The behaviour of `uplink.c` does not change and its existing tests prove it.
2. The transport is a set of injected functions: connect, publish, wait for a PUBACK with a timeout, disconnect. As with `tank_net_ops` (S-159), the logic is tested without a network.
3. One message is in flight at a time, as on the UART path.
4. If no matching PUBACK arrives in time, the publisher disconnects and reports failure. The batch is resent after reconnecting. A PUBACK for any other message ID is counted and ignored, and does not extend the wait.
5. The PUBACK timeout is configuration, 10 s by default (ADR-0004 decision 8's figure).

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/src/record/record_batch.c`, `.h` | New: pack log items into the CBOR batch (moved from `uplink.c`) |
| `firmware/src/communications/uplink.c`, `.h` | Use the shared packing; no behaviour change |
| `firmware/src/communications/mqtt_publisher.c`, `.h` | New: the publisher, a `tank_log_send_fn` |
| `firmware/cmake/tank_app_sources.cmake` | Add `record_batch.c`, which `uplink.c` now needs. The publisher is added in S-164 |
| `firmware/tests/communications_mqtt_publisher/` | New ztest suite with a fake transport |
| `firmware/tests/communications_uplink/`, `firmware/tests/hardware_esp32_uart/` | Add `record_batch.c` to their source lists |
| `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` | Updated in the same PR |

---

## Interfaces touched

None. No change to `interfaces/` or `shared/link-protocol/`.

---

## Acceptance criteria

1. Up to five items go out as one message on `tank/{device_id}/records`, with the same bytes `uplink.c` produces for the same items.
2. Items are reported delivered only after the matching PUBACK. A stale PUBACK never confirms a batch.
3. With a failed connect, failed publish or missing PUBACK, nothing is acknowledged in the flash log and the same records are sent again, oldest first.
4. When a later message of a batch fails, only the messages already confirmed are acknowledged.
5. The time spent on one message is bounded by the configured timeout.
6. A device ID that is empty, too long or contains `/`, `+` or `#` is refused.
7. The publisher has no subscribe or receive-command path.
8. The existing uplink tests pass without a change to their assertions, and `firmware/ci.sh` passes with the 80 % coverage gate.

---

## Test plan

- **Unit (ztest, `native_sim`):** the real flash log and forwarder with a fake transport: clean send, connect failure, publish failure, lost PUBACK then recovery, stale PUBACK, partial batch, outage backlog with a gap record, bad device IDs, bad arguments.
- **Build:** `native_sim` and `frdm_mcxn947/mcxn947/cpu0`.
- **Bench:** none. Nothing in this story runs on the board differently from today.

---

## Out of scope

- TLS, the device key, certificates and provisioning (S-163).
- Zephyr's MQTT client, wiring into the application and any real broker (S-164).
- Any AWS resource or cloud account.
- The live cable reconnect defect found in S-159. It matters from S-164 on, because outage recovery depends on it, and needs its own decision.
- An item that can never be encoded still blocks the items behind it, as today.

---

## Open questions

None blocks this story. For the ones after it:

1. `[Confirm]` S-163: is the key held in Zephyr's PSA secure storage enough for the pilot, or must it be in the MCXN947's hardware key store? Zephyr's TLS sockets accept a PSA-held private key; whether the hardware store works from Zephyr is not verified.
2. `[Confirm]` S-164: does MQTT over TLS fit in RAM beside the current 78 KB (S-159)? To be measured.

---

## PR checklist notes

- Title: `feat(firmware): add the FRDM MQTT publisher logic (S-162)`
- Branch: `feature/S-162-frdm-mqtt-publisher` from `develop`.
- Aim for under about 300 changed lines, tests included; if the tests push it over, say so in the PR.
