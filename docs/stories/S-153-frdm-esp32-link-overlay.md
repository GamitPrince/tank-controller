# S-153: FRDM→ESP32 link UART and flash log partition on the real board

**Story ID:** S-153
**GitHub issue:** TBD (open a `story`-labelled issue titled `S-153: ...` before the PR)
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1. Communications/hardware configuration only. The FRDM→ESP32 link is outbound telemetry to the comms helper (ADR-0004 decision 4). Input/comms only — no write path to the hardwired safety chain.
**Review flags:** `safety` label (the overlay also holds the S-131 safety-chain status-read config). The pin arrangement is **decided in this story** and already matches the ESP32 side (S-148), so no new EE pin data is required; the EE/tech lead only confirm the physical jumpers on the bench. CODEOWNERS does **not** force EE approval on `firmware/app/boards/` (only `/firmware/src/safety/` and `/docs/safety/`), so one independent approval from a non-author collaborator satisfies the ruleset.

---

## Goal

Make the full `firmware/app` build and run on the real FRDM-MCXN947 with the uplink forwarder active, by adding to `firmware/app/boards/frdm_mcxn947.overlay`:

1. the board's LPUART2 (`arduino_serial`) as the FRDM→ESP32 link, selected as chosen **`tank,esp32-uart`** (115200 8N1, interrupt-driven); and
2. a flash partition on the on-board W25Q64 (FlexSPI), selected as chosen **`tank,log-partition`**.

This unblocks S-149 criteria 3–6 (end-to-end batch publish → broker PUBACK → DELIVERED write-back), which cannot run today because the FRDM never transmits over the link.

---

## Background: why this is needed (verified 2026-12-10)

- S-131 built `frdm_mcxn947.overlay` for the sensors only (SPI 6×MAX31865 + AD4111, and the 16 GPIO digital inputs). It defines **no** `tank,esp32-uart` and **no** `tank,log-partition`. Only `native_sim.overlay` defines those two chosen nodes.
- `firmware/app/src/main.c:22` resolves the link UART as
  `COND_CODE_1(DT_HAS_CHOSEN(tank_esp32_uart), DEVICE_DT_GET(DT_CHOSEN(tank_esp32_uart)), (NULL))`
  and `main.c:61` sets `.esp32_uart = have_id ? ESP32_UART : NULL`. With no chosen node the UART is **NULL**, and `tank_app` starts the uplink only when `esp32_uart != NULL` (`tank_app.c:115/156/174`). So the real board never forwards batches.
- `main.c:18/52–54` uses `DT_CHOSEN(tank_log_partition)` **unconditionally**, so the full app will not even build for `frdm_mcxn947` without that node. (main.c uses only these two `tank,*` chosen nodes; nothing else is needed for the build.)
- Bench evidence (S-149, 2026-12-10): the ESP32 reaches the broker but holds at `records 0 ... path 1` because no UART frames arrive from the FRDM. This overlay gap — not the sensor wiring — is the cause.

---

## Decisions already made (upstream)

- FRDM↔ESP32 link is UART (ADR-0004 decision 4); the FRDM keeps data and buffer, the ESP32 is the comms helper (decision 3).
- Link framing is the shared COBS/CRC/sequence protocol in `shared/link-protocol/` (S-042/S-045/S-056); this story does not touch it.
- Link UART is 115200 8N1, found through the chosen node `tank,esp32-uart` (`firmware/src/hardware/esp32_uart.h`); the driver uses the **interrupt-driven** UART API (`uart_irq_callback_user_data_set`, `uart_irq_rx_enable`, `uart_fifo_read`, `uart_poll_out` in `esp32_uart.c`).
- The flash log is a compact append-only delta-encoded log (ADR-0004 decision 12), selected through `tank,log-partition`. `native_sim.overlay`'s own comment states the real overlay "points tank,log-partition at the external W25Q64, tank,esp32-uart at the real UART."
- The ESP32 side (S-148, merged) already fixes the link wiring: `esp32/components/link_endpoint/include/link_uart_espidf.h` and `esp32/app/README.md` define ESP32 UART1 on GPIO4 (TX) / GPIO5 (RX), wired to **FRDM Arduino D0 (P4_3, LPUART2 RX)** and **D1 (P4_2, LPUART2 TX)**.

---

## Pin arrangement — DECIDED in this story

Chosen to (a) match the ESP32 side already shipped in S-148, (b) avoid the debug console, and (c) avoid every pin S-131 used, after reading the Zephyr board files
(`zephyr/boards/nxp/frdm_mcxn947/frdm_mcxn947.dtsi`, `…_cpu0.dtsi`, `…-pinctrl.dtsi`):

- **Debug console is `flexcomm4_lpuart4`** (`zephyr,console/shell-uart/uart-mcumgr` in `…_cpu0.dtsi`) — left untouched. The link must NOT use LPUART4.
- **Link UART = `flexcomm2_lpuart2`** (the board's `arduino_serial`): `pinmux_flexcomm2_lpuart` = `FC2_P2 = PIO4_2` (TX), `FC2_P3 = PIO4_3` (RX); Arduino header D1/D0. These are on **gpio4**; every S-131 digital input is on **gpio0**, and the SPI bus is `flexcomm1` — no collision. LPFLEXCOMM2's I2C alias (`flexcomm2_lpi2c2` / `arduino_i2c`) is unused by the app and is held disabled so the instance stays a UART.
- **Flash log = on-board W25Q64** (`w25q64jvssiq` on `&flexspi`, `ext_flash_ctrl`, `status="disabled"` by default → enable). On-board NOR, dedicated FlexSPI pins, no header/jumper wiring. On-chip flash is not used because its MCUboot layout (boot + slot0 + slot1) fills the 2 MB with no free region.

### Bench wiring (matches esp32/app README, S-148) — 3V3 logic both sides

| Signal | FRDM-MCXN947 | ESP32-S3 |
|---|---|---|
| FRDM TX → ESP32 RX | Arduino **D1** (P4_2, LPUART2 TX) | J6 pin 9, **GPIO5** (UART1 RX) |
| ESP32 TX → FRDM RX | Arduino **D0** (P4_3, LPUART2 RX) | J6 pin 7, **GPIO4** (UART1 TX) |
| Ground | any GND | any GND (common) |

### Overlay additions (as built — verified against the Zephyr 4.5.0 board tree, 2026-12-10)

Reading the board tree (`frdm_mcxn947.dtsi`, `..._cpu0.dtsi`) showed the design snippet
could be simplified, so the as-built overlay is smaller and avoids a `partition@0` clash:

- `&flexcomm2`, `&flexcomm2_lpuart2`, `&flexspi`, `&ext_flash_ctrl` and `&w25q64jvssiq`
  are already `okay` in the board dtsi, and LPUART2 already has
  `pinctrl-0 = <&pinmux_flexcomm2_lpuart>` and `current-speed = <115200>`. Only
  `&flexcomm2_lpi2c2` is held disabled to keep LPFLEXCOMM2 a UART.
- `..._cpu0.dtsi` already defines `storage_partition` spanning the full 8 MB W25Q64, so
  the log **reuses `storage_partition`** (as `native_sim.overlay` reuses its own).
  Redefining a `partition@0` would clash with it.

```dts
&flexcomm2_lpi2c2 {
	status = "disabled";
};

/ {
	chosen {
		tank,esp32-uart  = &flexcomm2_lpuart2;
		tank,log-partition = &storage_partition; /* on-board W25Q64, 8 MB */
	};
};
```

### Board Kconfig additions (`firmware/app/boards/frdm_mcxn947_mcxn947_cpu0.conf`, new)

`CONFIG_FLASH`, `CONFIG_SERIAL` and `CONFIG_UART_INTERRUPT_DRIVEN` are already set for
every board in `firmware/app/prj.conf`, so the board file only asserts the external
FlexSPI NOR driver (confirmed symbol; `default y` once `&ext_flash_ctrl` is `okay`):

```
CONFIG_FLASH_MCUX_FLEXSPI_NOR=y
```

### Filename — the overlay must be named for the normalised board target

Zephyr 4.5 rejects bare `-b frdm_mcxn947` as ambiguous; the qualified target is
**`frdm_mcxn947/mcxn947/cpu0`**. For a qualified target Zephyr applies only
`frdm_mcxn947_mcxn947_cpu0.overlay`/`.conf`, **not** the board-name files. The S-131
overlay was committed as `frdm_mcxn947.overlay`, so it was never applied to the real app
build; this story renames it to `frdm_mcxn947_mcxn947_cpu0.overlay`.

### Blocker found: S-131's sensor overlay does not parse for this board

Once the overlay is actually applied, the build fails in S-131's own content:
`devicetree error: ... undefined node label 'spi1'`. S-131 uses `&spi1`, `&i2c0` and the
macro `MCXN947_SPI1_MOSI_PIN`, none of which exist on mcxn947 (the real SPI label is
`flexcomm1_lpspi1`; that pinmux macro is defined nowhere). So the **full** `firmware/app`
cannot build for `frdm_mcxn947/mcxn947/cpu0` until S-131's SPI/GPIO/analog overlay is
rewritten to real board labels and the EE's actual pin mux — hardware and safety-read
configuration, a separate story with EE review. **This story delivers and verifies only
the link UART + flash-log additions** (both chosen nodes and the FlexSPI NOR driver
resolve in isolation under the correct filename); it deliberately leaves S-131's sensor
content unchanged. Acceptance criterion 1 below is therefore met for the link+flash
chosen nodes but the whole-app FRDM build stays blocked on the S-131 fix.

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/app/boards/frdm_mcxn947_mcxn947_cpu0.overlay` | Renamed from `frdm_mcxn947.overlay` (so Zephyr applies it to the qualified target); add LPUART2 link chosen `tank,esp32-uart`, flash-log chosen `tank,log-partition` reusing `storage_partition`, and hold `flexcomm2_lpi2c2` disabled. S-131 sensor content unchanged. |
| `firmware/app/boards/frdm_mcxn947_mcxn947_cpu0.conf` | New: assert the FlexSPI NOR driver for the W25Q64. |
| `docs/stories/S-153-frdm-esp32-link-overlay.md` | This spec (new). |
| `CHANGELOG.md` | New entry under `[Unreleased]`. |
| `PROJECT-STATUS.md` | Refresh per Definition of Done (S-143). |
| `docs/stories/README.md` | New S-153 row. |

No `firmware/src/` change. No interfaces change. No Alembic migration. No CI workflow change.

---

## Interfaces touched

None. No change to `interfaces/` or `shared/link-protocol/`.

---

## Acceptance criteria

1. Under `west build -b frdm_mcxn947/mcxn947/cpu0`, the overlay is applied and the chosen `tank,esp32-uart` (→ `flexcomm2_lpuart2`) and `tank,log-partition` (→ `storage_partition`) both resolve, with `CONFIG_FLASH_MCUX_FLEXSPI_NOR=y` — **verified in isolation** (the link+flash additions alone configure cleanly). `native_sim/native/64` is unchanged and still green. **Not yet met:** the whole-app FRDM build, which stays blocked on the S-131 sensor-overlay parse errors above (separate story).
2. At boot the chosen `tank,esp32-uart` resolves to `flexcomm2_lpuart2` → `ESP32_UART != NULL` → the uplink forwarder starts (given a provisioned device ID).
3. The chosen `tank,log-partition` resolves to the W25Q64 partition and the flash log initialises without error.
4. The console still works on `flexcomm4_lpuart4`; grep confirms the overlay adds **no** write path to the hardwired safety chain and does not touch any S-131 safety-read pin (all on gpio0).
5. `firmware/src/` unchanged; existing ztest/Twister suites still pass.
6. **Bench (off-CI, resumes S-149 criterion 3):** with D1/D0↔GPIO5/GPIO4 + GND wired, the FRDM forwards a batch; on the ESP32 monitor `records`/`published`/`confirmed` increment, one batch reaches `tank/{device_id}/records` with a broker PUBACK, and the ESP32 writes DELIVERED back. ACK timestamps recorded.
7. `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` updated in the same PR.
8. Bench/EE test record (wiring photo/notes, boot log, end-to-end evidence) filed privately.

---

## Test plan

- **On-CI / build:** `west build -b native_sim` (unchanged) and `west build -b frdm_mcxn947` both succeed; existing firmware suites green; coverage unaffected (overlay/conf are configuration).
- **Off-CI bench:** wire D1→GPIO5, D0→GPIO4, GND↔GND; flash `firmware/app` to the FRDM (pyocd, `firmware/.venv`); run the ESP32 monitor on COM6; verify criterion 6 end-to-end; then hand back to S-149 for criteria 4–6.

---

## Out of scope

- S-149 criteria 4–6 (independent broker-side CBOR decode, broker-outage replay, invalid-cert rejection) — stay in S-149.
- The `provision.py` NVS bugfix found on the 2026-12-10 bench — its own bugfix story/PR.
- Clock-sync / health / watchdog on real hardware (S-151).
- Any change to `shared/link-protocol/`, the ESP32 firmware, or `firmware/src/`.

---

## Open questions

None blocking. The pin arrangement is decided and matches the shipped ESP32 side (S-148); the EE/tech lead only confirm the physical jumpers and 3V3-logic compatibility on the bench (both boards are 3V3). The exact FlexSPI-NOR Kconfig symbol is confirmed during the build.

---

## PR checklist notes

- [ ] Title: `feat(firmware): add FRDM→ESP32 link UART and flash log partition overlay (S-153)`
- [ ] Branch: `feature/S-153-frdm-esp32-link-overlay` from `develop`.
- [ ] `Closes #<issue>` — open a `story`-labelled issue titled `S-153: ...` first.
- [ ] `safety` label applied.
- [ ] One independent approval from a non-author collaborator.
- [ ] No secrets, hardware schematics or private test records committed.
- [ ] `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` updated.
- [ ] `native_sim` and `frdm_mcxn947` builds both pass; `firmware/src/` unchanged.
- [ ] Bench/EE test record filed privately.
