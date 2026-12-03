# S-121: ESP32 IoT glue — Wi-Fi/4G networking, MQTT TLS client, provisioning

- Story ID: S-121 (issue #247).
- Epic: E3 (P1-12). Points: 5. Priority: Must. Component: ESP32 firmware. Review flag: one collaborator other than the author. Not a safety path.

## Goal

Add the networking and MQTT layer to the ESP32 firmware so it can connect to AWS IoT Core over Wi-Fi or 4G (PPP) and publish device batches using the publisher component (S-064). Include the provisioning state management that stores the device ID and certificate so the publisher and MQTT client know who they are.

This is the last ESP32 story before the first end-to-end bench test: FRDM → ESP32 → IoT Core.

## Phase check

Phase 1, transmit only. The ESP32 connects, publishes `tank/{device_id}/records` at QoS 1, and reads back only PUBACKs. It subscribes to nothing. Nothing here commands the FRDM or the plant. The hardwired safety chain is not involved.

## Decisions already made

- **ADR-0004 decision 2 and 8:** Wi-Fi is the primary path; 4G (A7672S over PPP) is the backup. The ESP32 switches between them on its own. A path has failed when the cloud has not acknowledged for about 10 s; failover timing is verified in bench tests.
- **ADR-0004 decision 7 and amendment 4:** MQTT over TLS, QoS 1, outbound only, `tank/{device_id}/records`.
- **ADR-0004 decision 5 and amendment 3:** `shared/link-protocol/` is the shared link library; both boards compile the same files.
- **ADR-0005 decisions 1, 5 and 8:** per-device private key made on the ESP32 and never transmitted; the signed certificate from our CA is stored in NVS flash; signed boot and flash encryption are enabled on site units (eFuse steps are a release procedure, not a code path).
- **ADR-0006 decision 3:** testable logic goes into an `esp32/components/iot-glue/` standard-C module tested on the host with Unity. Thin wrappers over ESP-IDF's Wi-Fi, 4G PPP, TLS and MQTT client are excluded from the 80% gate and are covered by recorded bench tests (P1-25).
- **ADR-0006 decision 5:** A7672S as PPP — the same TLS and MQTT code runs on both paths.
- **S-064:** `tank_publisher_init()` takes a `publish_fn` and `device_id`; this component provides both.
- **S-061:** the FRDM encodes the factory device ID into every CBOR batch; the ESP32 receives the device ID from the FRDM over UART using a link-protocol PROVISIONING frame (new frame type, defined here).

## Implementation

### Component: `esp32/components/iot-glue/`

Standard C (C11), no ESP-IDF headers at the interface. The header exposes the testable state; ESP-IDF calls are hidden behind callbacks that tests stub.

**`include/iot_glue.h`** — public interface:

```c
/* Maximum device ID length (matches S-061 and publisher.h). */
#define TANK_IOT_DEVICE_ID_MAX   32U
/* Maximum DER certificate size stored in NVS. */
#define TANK_IOT_CERT_MAX        4096U

/* Send bytes to the MQTT broker; returns message id > 0 or negative error. */
typedef int (*tank_iot_mqtt_publish_fn)(void *ctx, const char *topic,
                                        const uint8_t *payload, size_t len);

struct tank_iot_config {
    /* Callbacks to the ESP-IDF layer; excluded from host tests. */
    tank_iot_mqtt_publish_fn mqtt_publish;
    void *mqtt_ctx;
};

struct tank_iot_state {
    char     device_id[TANK_IOT_DEVICE_ID_MAX + 1U];
    uint8_t  cert[TANK_IOT_CERT_MAX];
    size_t   cert_len;
    bool     device_id_set;
    bool     cert_set;
};

/* Returns 0, or -EINVAL for a NULL argument. */
int  tank_iot_init(struct tank_iot_state *s, const struct tank_iot_config *cfg);

/* Returns true when both device_id and cert are stored. */
bool tank_iot_is_provisioned(const struct tank_iot_state *s);

/*
 * Store the device ID received in a PROVISIONING frame. Validates format
 * (non-empty, ≤ TANK_IOT_DEVICE_ID_MAX, no '/', '+', '#').
 * Returns 0, -EINVAL for NULL or bad format.
 */
int  tank_iot_set_device_id(struct tank_iot_state *s, const char *id, size_t len);

/*
 * Store the DER certificate received in a PROVISIONING frame or loaded from
 * NVS. Returns 0, -EINVAL for NULL or zero/oversized cert.
 */
int  tank_iot_set_cert(struct tank_iot_state *s, const uint8_t *cert, size_t len);

/* The publish_fn suitable for tank_publisher_init(); NULL when not provisioned. */
tank_iot_mqtt_publish_fn tank_iot_publish_fn(const struct tank_iot_state *s);
```

**`iot_glue.c`** — logic only. All `#ifdef TANK_IOT_ESPIDF` blocks are compiled only in the real firmware build, so the host test sees none of them.

### PROVISIONING frame type

The link-protocol frame type byte `0x03` is reserved for `TANK_LINK_TYPE_PROVISIONING`. The FRDM sends this frame at boot (and again if the ESP32 requests it). The payload is CBOR: a map with keys `"device_id"` (text string) and `"cert"` (byte string, DER). The ESP32 decodes the CBOR and calls `tank_iot_set_device_id()` and `tank_iot_set_cert()`. This frame type is handled by the existing `tank_link_endpoint_push()` by passing the payload to the provisioning callback; the endpoint header gains `provisioning_fn` alongside `record_fn` [Confirm: check that adding a second callback does not break S-047 tests].

### Failover state machine (testable logic)

```c
enum tank_iot_net_state {
    TANK_IOT_NET_WIFI = 0,
    TANK_IOT_NET_4G,
    TANK_IOT_NET_NONE,
};
```

A `tank_iot_failover` struct holds:
- current path, time since last cloud ack, hysteresis counters.
- `tank_iot_failover_tick(f, acked, now_ms)` — called every second; returns the path to use.
- State transitions: WIFI → 4G after 10 s without ack; 4G → WIFI after a steady WIFI period of 2 min.

This is pure logic, no ESP-IDF, and is fully host-testable.

### NVS persistence (thin wrapper, excluded from gate)

`tank_iot_nvs_load()` and `tank_iot_nvs_save()` call `nvs_open` / `nvs_get_blob` / `nvs_set_blob`. They are wrapped behind a function-pointer table for the host build (stubbed as in-memory arrays).

### ESP-IDF glue (thin wrappers, excluded from gate)

- Wi-Fi: `esp_wifi_*` connect/disconnect/event-handler registration.
- 4G PPP: `esp_modem_*` with the A7672S AT adapter. If `esp_modem` does not support the A7672S directly, a small AT command set covers CREG, CGREG, CGDCONT, PPP dial; [Confirm with EE if the A7672S variant in the K-tron board uses standard 3GPP AT].
- MQTT client: `esp_mqtt_client_*` configured with our CA cert, the device cert and the private key from NVS. The `MQTT_EVENT_PUBLISHED` event calls `tank_publisher_on_puback()`.
- Main task: boots, loads NVS, waits for provisioning if not yet provisioned, connects to Wi-Fi or 4G, connects MQTT, then hands off to the publisher loop.

### Tests: `esp32/tests/test_iot_glue.c`

Testable logic only (host build):
- `init` with NULL arguments returns -EINVAL.
- After `init`, `is_provisioned()` is false.
- `set_device_id()` accepts a 32-character ID and stores it; `is_provisioned()` stays false without cert.
- `set_device_id()` rejects an empty string, a 33-character string, and a string containing `/`, `+` or `#`.
- `set_cert()` accepts a 10-byte payload; `is_provisioned()` stays false without device_id.
- After `set_device_id()` and `set_cert()`, `is_provisioned()` is true.
- `set_cert()` rejects zero length and length > `TANK_IOT_CERT_MAX`.
- `publish_fn()` returns NULL when not provisioned and non-NULL when provisioned.
- Failover tick: WIFI → 4G transition after 10 s without ack.
- Failover tick: stays on WIFI while acks arrive.
- Failover tick: WIFI → NONE when WIFI connect fails.

### `esp32/tests/CMakeLists.txt` additions

Add `iot_glue` as a static library compiled from `${ESP32_DIR}/components/iot-glue/iot_glue.c` with `STRICT_FLAGS` and `COVERAGE_FLAGS`. Add `test_iot_glue` executable linking `iot_glue` and `unity`.

## Interfaces touched

`shared/link-protocol/` — `link_frame.h` gains `TANK_LINK_TYPE_PROVISIONING = 0x03`; `link_endpoint.h` gains `provisioning_fn` callback in `struct tank_link_endpoint`. Both changes are backwards-compatible (new frame type is ignored if `provisioning_fn` is NULL; existing tests pass).

## Acceptance criteria

1. `tank_iot_init()` returns -EINVAL for NULL arguments; 0 otherwise.
2. `tank_iot_is_provisioned()` returns false until both device ID and cert are set.
3. Device ID validation: rejects empty, > 32 chars, `/`, `+`, `#`; accepts valid ID up to 32 chars.
4. Certificate validation: rejects zero length and > `TANK_IOT_CERT_MAX`; accepts valid DER bytes.
5. After both are set, `is_provisioned()` is true and `publish_fn()` returns non-NULL.
6. Failover tick transitions WIFI → 4G after 10 s without ack, then stays on 4G until WIFI recovers.
7. The `esp32` CI job remains green; the 80% gate holds on `esp32/components/`.
8. `shared/link-protocol/` changes pass the `firmware` CI job without breaking S-047 tests.

## Test plan

Host tests with Unity run by `esp32/ci.sh` (the `esp32` CI job). The failover state machine, provisioning state management and device ID/cert validation are all tested on the host. The thin wrappers (Wi-Fi, 4G PPP, MQTT TLS) are **not** tested here; they are covered by the first real bench test with the boards (P1-25): FRDM connected to ESP32 by UART, ESP32 connected to the IoT Core test broker, an end-to-end batch delivered and acknowledged.

## Dependencies

- **S-064** (merged): `tank_publisher_init()` and `tank_publisher_on_puback()` are the upstream APIs this glue layer wires into.
- **P1-25** (not yet written): bench test for the ESP-IDF wrappers and the full end-to-end path.
- **EE confirmation** `[Confirm]`: A7672S AT command set for the K-tron board (PPP, signal strength, SIM registration).
- **EE confirmation** `[Confirm]`: UART pins and power rail for the ESP32-S3 on the K-tron board.

## Out of scope

- Real Wi-Fi SSID/password configuration (provisioned separately, not by this story).
- Real 4G SIM provisioning.
- Secure boot key generation and eFuse burning (a release procedure with the EE, documented in `docs/release/`; placeholder `#ifdef TANK_IOT_SECURE_BOOT` guards in `app_main.c` are added here but the actual steps are out of scope).
- OTA firmware updates on the ESP32.
- Dashboard or cloud changes.
- The FRDM side of the PROVISIONING frame (a future story, after S-121 is merged and the frame type is defined here).
- Bench test execution (P1-25).

## Open questions [Confirm]

1. **A7672S modem driver:** does `esp_modem` support the A7672S out of the box, or is an AT adapter needed? The `esp_modem` component supports SIM7600 / A76xx families via `DCE_USE_SIM7600`; `[Confirm]` whether the K-tron board's exact variant is in the support list.
2. **Provisioning callback:** adding `provisioning_fn` to `struct tank_link_endpoint` changes the struct size; `[Confirm]` that the FRDM firmware and all existing tests initialise it to NULL (zero-initialised structs are fine; the endpoint already checks for NULL record_fn).
3. **Certificate format:** is the cert stored and transmitted as DER (binary) or PEM (ASCII)? AWS IoT Core's SDK accepts both; `[Confirm]` with tech lead so NVS key names and frame payload encoding match.
4. **10 s failover timeout:** ADR-0004 decision 8 says "about 10 s [Confirm; configurable, tuned in testing]"; expose as `#define TANK_IOT_FAILOVER_TIMEOUT_MS 10000U` so it can be changed without a code change.

## PR checklist notes

Title `feat(firmware): ESP32 IoT glue — networking, MQTT TLS, provisioning (S-121)`, branch `feature/S-121-esp32-iot-glue`, `Closes #247`. No `safety` label.
