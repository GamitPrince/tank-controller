# Tank-AI ESP32-S3 application (S-148)

The comms helper. A batch the FRDM sends over the UART link is published as
one QoS 1 MQTT message on `tank/{device_id}/records` and confirmed back to the
FRDM only after the broker's PUBACK (S-064, ADR-0004 decisions 3 to 7).

The application is composition only: the decisions live in the host-tested
components in `esp32/components/` and in `shared/link-protocol/`. The ESP-IDF
calls sit behind `TANK_IOT_ESPIDF`, so `esp32/ci.sh` and the 80% coverage gate
measure the same standard C as before (ADR-0006 decision 3).

Phase 1 is send-only: nothing here subscribes to a topic, and nothing commands
the FRDM or the plant.

## Bench wiring (confirmed 2026-12-09)

Four wires between the two boards. Power the FRDM only; the ESP32 board takes
3.3 V from it.

| Wire | ESP32-S3 + A7672S board | FRDM-MCXN947 |
| --- | --- | --- |
| Power | J6 pin 1 (3V3) | Arduino `3V3` |
| Ground | J6 pin 41 (GND) | Arduino `GND` |
| ESP32 to FRDM | J6 pin 7 (GPIO4, UART1 TX) | Arduino `D0` (P4_3, LPUART2 RX) |
| FRDM to ESP32 | J6 pin 9 (GPIO5, UART1 RX) | Arduino `D1` (P4_2, LPUART2 TX) |

115200 8-N-1, both ends 3.3 V, no level shifter, no flow control (the framed
protocol confirms and resends by itself).

- Do **not** also power the ESP32 board over USB or `VIN` while the 3V3 wire is
  connected: unplug the 3V3 wire before flashing over USB.
- The A7672S modem is fed from `VIN` (5 to 12 V), not from 3V3, so it stays off
  in this setup. 4G is deferred until an antenna and a SIM are available.
- The FRDM's own debug console is LPUART4 (P1_8 / P1_9) and is left alone.

## Build

ESP-IDF v6.1.1. On Windows the tools must sit on a path with no space
(`IDF_TOOLS_PATH=C:\esp\tools`), or the Xtensa `-dynconfig` build failure from
S-147 comes back.

```
idf.py set-target esp32s3
idf.py build
```

## Provision the board

Nothing secret is compiled into the image. The application reads NVS namespace
`tank` at boot and refuses to publish if a key is missing.

Keys: `device_id`, `wifi_ssid`, `wifi_pass`, `mqtt_uri`, `root_ca`,
`client_crt`, `client_key`. Fill `.env` from `env.example` with your credentials
and paths, then run the provisioning script:

```
python provision.py                 # Generate NVS binary and flash to COM6
python provision.py --only-generate # Generate binary only (provisioning.bin)
python provision.py --port COM5     # Flash to a different serial port
```

The script reads `.env`, embeds the credentials and PEM file content into an NVS binary,
and flashes it to offset 0x9000.

Run it with the **ESP-IDF python environment**, not the system python: it calls
`nvs_partition_gen.py` with its own interpreter, and only the IDF environment has
`esp_idf_nvs_partition_gen` installed. Either run `export.ps1` first, or call the
interpreter directly, for example
`C:\esp\tools\python_env\idf6.1_py3.14_env\Scripts\python.exe provision.py`.
With the system python the script stops at `No module named esp_idf_nvs_partition_gen`
(S-156 finding 2).

**Before provisioning:**
1. Fill `.env` from `env.example` with your device ID, Wi-Fi SSID/password, MQTT endpoint,
   and paths to PEM files (root CA, client cert, client key).
2. Keep the PEM files **outside this repository** (e.g., `C:\Users\<user>\esp32-certs`).
   The certificate and key never enter git (ADR-0005).

**After provisioning:**
Flash and watch the serial output to confirm Wi-Fi and MQTT boot up:

```
idf.py -p COM6 flash monitor
```

Look for log lines from `tank_app`: device ID, MQTT topic, Wi-Fi join, and broker connection.

## Flash and watch

```
idf.py -p COM6 flash monitor
```

The log reports the device id, the topic, the Wi-Fi join, the broker
connection, and then a counter line with records received, published and
confirmed.
