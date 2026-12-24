# S-164: Connect the FRDM to a broker over MQTT and TLS

**Story ID:** S-164
**GitHub issue:** #360 (labels `story`, `firmware`)
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1. Outbound monitoring data only. The device publishes and never subscribes, so nothing received can reach the plant or the measurement. No control, no actuation, no new signal. Nothing under `firmware/src/safety/` is touched.
**Review flags:** one approval from a non-author collaborator. No `safety` label. `interfaces/` is not changed.

---

## Goal

The FRDM has a working connection to a test broker on the bench, over its own Ethernet port, with TLS and its own certificate. Both sides refuse a stranger.

**Split on 23 Dec 2026** (tech lead) to keep each pull request small: this story brings the connection, and [S-169](S-169-frdm-mqtt-wiring.md) starts it from the application and proves sending and outages. The decisions below cover both.

---

## Background

These parts exist and are not connected to each other:

| Part | Story |
|---|---|
| Publisher logic: batches, QoS 1, one message at a time, waits for the PUBACK | S-162, fake broker only |
| Device key, made on the board and never exported | S-163, bench-checked |
| Device certificate and the broker's CA certificate | S-166, bench-checked |
| Ethernet that recovers after a reconnect | S-168, bench-checked |

Read in the pinned Zephyr 4.5.0:

- Its TLS sockets accept a private key that stays in PSA (`TLS_CREDENTIAL_PRIVATE_KEY_PSA`). They use only the key's number. Our key's permissions (ECDSA, any hash, sign hash) allow this.
- Its MQTT client runs over those sockets.
- It checks certificate dates only with `CONFIG_MBEDTLS_HAVE_TIME_DATE` and a set system clock. Today our SNTP result goes only to the record time, not to the system clock.
- It can check a broker's name or IP address against the certificate.

Seen on the bench in S-168: about 9 of 23 clock requests got no answer in 24 minutes with the link up. If the board loses messages in general, this story will meet it.

---

## Decisions already made

1. MQTT over TLS, QoS 1, a certificate per device, outbound only (ADR-0004 decision 7).
2. Topic `tank/{device_id}/records`, up to five records a message, oldest first (AGENTS.md section 6, S-162).
3. The device key and certificate are the FRDM's only identity (ADR-0005 as amended 23 Dec 2026).
4. In an outage records wait in the flash log. There is no second path (ADR-0004 as amended 23 Dec 2026).
5. The ESP32, the link protocol and the UART uplink stay in the repository, dormant (S-161).
6. Real cloud accounts are not part of this. The run against AWS IoT Core is the tech lead's.

## Decisions made in this story (approved by the tech lead, 23 Dec 2026)

1. **Measure lost messages first**, before any code: ping the board from the PC, at least 500 times. The result goes into this spec. If more than 1 in 100 is lost, stop and ask before going on.
2. **The transport is a thin module** that implements the S-162 `tank_mqtt_ops` with Zephyr's MQTT client. Every step has a time limit, so a silent broker cannot hold the uplink thread for ever. It has no subscribe call.
3. **TLS always, both sides checked.** There is no build option without TLS, or that skips checking the broker. TLS 1.2 or newer.
4. **No connection before the clock is set.** Without a time the broker's certificate dates cannot be checked. Records go on being logged and are sent later. The consequence: a site that blocks the time server sends nothing. See open question 1.
5. **The clock step** also sets Zephyr's system clock after each successful SNTP sync. The record time works as before.
6. **Broker address:** a build setting, `CONFIG_TANK_MQTT_BROKER_HOST`, empty by default, with the port 8883. Empty means records are logged and not sent. The bench address is given on the build command line and never committed.
7. **The application uses this path on the FRDM** instead of the UART to the ESP32, which only fails there today. The dormant code stays, with its tests.
8. **A failure here never stops scanning or logging.** Missing or unusable certificates mean: log the reason, send nothing.
9. **Test broker:** Mosquitto on the tech lead's PC, for the bench only. It demands a client certificate, takes the device ID from it, and allows each device only its own topic (ADR-0005 decision 9). Its certificate comes from the S-166 development CA. Its configuration goes in the repository; keys, certificates and addresses do not.

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/src/communications/mqtt_tls.c`, `.h` | New: the transport (decisions 2 and 3) |
| `firmware/src/communications/net_zephyr.c` | Set the system clock after a sync |
| `firmware/src/communications/uplink_service.c` | Larger stack if the TLS handshake needs it, as configuration |
| `firmware/app/Kconfig`, `firmware/cmake/tank_app_sources.cmake`, board `.conf` | The settings above, and TLS and MQTT for the FRDM |
| `firmware/bench/mosquitto.conf`, `acl.txt`, `README.md` | New: broker configuration and the bench steps |
| `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` | Updated in the same PR |

`.github/workflows/` is not changed.

---

## Bench results

**Lost messages (criterion 1), 23 Dec 2026:** none. The board answered 660 of 660 pings from the PC: 300 of 32 bytes, 300 of 1200 bytes, and 60 without a pause. The unanswered clock requests are therefore not a general loss on the bench network; the public time servers are the likelier cause, not proven.

The results below are from 23 and 24 Dec 2026, with Mosquitto 2.1.4 on a PC on the same network and the wiring of S-169 in the image.

**Connection (criterion 2):** the FRDM connected with TLS 1.2 and its own certificate, and its messages arrived on its own topic.

**Refused by the device (criterion 3):** a broker certificate from another CA, an expired one, and one for another address. Each time the board logged `TLS handshake error: -0x2700`, sent nothing, and the broker never saw a client.

**Refused by the broker (criterion 4):** a client without a certificate and one with a certificate from another CA. A message on another device's topic was denied and did not reach the reader.

**Memory (criterion 5):**

| | Used | Of |
|---|---|---|
| Flash | 470,592 B | 2 MB (22 %), in a 960 KB slot |
| RAM | 142,216 B | 320 KB (43 %), so 57 % is free |
| Uplink thread's stack, most used | 4,228 B | 8,192 B |
| TLS heap, most used, handshake included | 9,688 B | 24,576 B |

**Found on the bench and fixed here:**

- The TLS 1.2 key derivation (`CONFIG_PSA_WANT_ALG_TLS12_PRF`) was off, and the handshake failed with -0x7F80.
- Each message waited for the PC's delayed TCP reply: 142 ms on the first day, 490 ms after the PC was restarted. With `TCP_NODELAY` it takes about 4 ms.

---

## Interfaces touched

None in `interfaces/`. The message is the S-062 batch, unchanged.

---

## Acceptance criteria

1. The share of lost pings is recorded in this spec.
2. Bench: the real FRDM connects to the test broker with TLS and its own certificate.
3. The device refuses a broker whose certificate comes from another CA, has expired, or is for another name.
4. The broker refuses a client without a certificate from our CA, and does not accept a message on another device's topic.
5. Flash and RAM use, the stack left in the uplink thread and the most TLS heap used are recorded. At least 20 % of the RAM stays free.
6. The FRDM image builds. CI passes with the 80 % coverage gate. No key, certificate, device ID or address is in the repository or the PR.

---

## Test plan

1. Measure lost pings (decision 1).
2. Build the FRDM image with TLS and MQTT on, before writing the transport fully, to see whether it fits (criterion 5).
3. The transport calls the real network, so like `net_zephyr.c` (S-159) it is not built for the unit tests and is proven on the bench, together with the wiring of S-169. The publisher logic has its tests from S-162.
4. Bench: criteria 2 to 5.

**What the tech lead does:** install Mosquitto on the PC, allow port 8883 from the private network in the Windows firewall, and unplug the cable when asked. The flash log still holds records from earlier bench days; they will be sent to the test broker first.

---

## Out of scope

- AWS IoT Core and any cloud account.
- Hardware key protection, which is needed before any site unit.
- WebSocket on port 443 (ADR-0004 decision 7), for sites that block 8883.
- The first message that gets stuck at startup (S-168).
- Real plant values: the inputs are not connected to the application yet, so records carry flagged qualities.
- Removing or changing the ESP32 or UART code.
- An item that can never be encoded still blocks the items behind it, as today.

---

## Open questions

1. `[Confirm]` Is a reachable time server a requirement for a site? Decision 4 makes it one. It does not block this story.
2. `[Confirm]` AWS IoT Core must offer a P-256 server certificate, because the FRDM reads no other kind (S-166). To be checked before the tech lead's run there; not needed for the test broker.

---

## PR checklist notes

- Title: `feat(firmware): connect to a broker over MQTT and TLS (S-164)`
- Branch: `feature/S-164-frdm-mqtt-tls` from `develop`.
- Tests: bench results recorded here; no unit test, see the test plan.
- Safety box: no safety function is touched. Interfaces box: `interfaces/` is not changed.
