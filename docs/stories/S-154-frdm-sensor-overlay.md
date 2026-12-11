# S-154: Fix the FRDM sensor overlay for the real mcxn947 board

**Story ID:** S-154
**GitHub issue:** #324
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1. Board description of input pins only. No control, no actuation, and no write path to the hardwired safety chain. The six SPI chip selects drive the MAX31865 modules and nothing else.
**Review flags:** `safety` label. DI1–DI2 and DI10–DI15 are hardwired safety-chain and alarm status reads, so the EE (@gamitriyan-del) reviews the pins even though CODEOWNERS does not force it on `firmware/app/boards/`. One approval from a non-author collaborator satisfies the ruleset.
**Stacked on:** S-153 (PR #323). Merge `develop` into this branch once #323 is squash-merged, before review.

---

## Goal

Make the full `firmware/app` build for the real target `frdm_mcxn947/mcxn947/cpu0` by rewriting the S-131 sensor section of `firmware/app/boards/frdm_mcxn947_mcxn947_cpu0.overlay` onto node labels and pins that exist on mcxn947.

## Background (verified 2026-12-10 and 2026-12-11)

- S-153 renamed the overlay so Zephyr applies it to the qualified target. It then found that the S-131 content does not parse: `devicetree error: undefined node label 'spi1'`. `&spi1`, `&i2c0` and `MCXN947_SPI1_{MOSI,MISO,SCK}_PIN` exist nowhere in Zephyr 4.5.0. The real SPI controller is `flexcomm1_lpspi1`.
- The S-131 pins are also unusable:
  - gpio0 13, 3 and 5 are each given to two inputs (DI5/DI12, DI7/DI14, DI8/DI15).
  - DI2 (low-low level, safety) sits on user button SW3 (P0_6), and DI3 on the red LED (P0_10).
  - No chip-select pins are defined.
  - The AD4111 node has no binding.
- The previous overlay name (`frdm_mcxn947.overlay`) was never applied to the qualified target (S-153). So the S-131 overlay never reached a real-board build of this application.
- No firmware code reads these nodes yet. The measurement and safety modules take sampled values (for example `tank_level_switch_sample(..., bool input_energised, ...)`), and `firmware/app/src/main.c` uses only the chosen `tank,esp32-uart` and `tank,log-partition`. This story describes the hardware; it adds no driver glue.

## Decisions already made

- SPI MAX31865 per PT100, six chip selects, shared SCK/MOSI/MISO (AGENTS.md section 5, ADR-0002 inventory).
- 15 of 16 optocoupler inputs used, channel 16 spare (decided 21 Nov 2026). Channels 1–2 and 10–15 are normally closed, 3–9 normally open (decided 20 Nov 2026). Contact sense, debounce and signal IDs stay in `interfaces/signals-v1.yaml` and are not repeated in the devicetree.
- S-153's link and flash additions (`tank,esp32-uart` = `flexcomm2_lpuart2` on P4_2/P4_3, `tank,log-partition` = `storage_partition`, `flexcomm2_lpi2c2` disabled) are correct and stay unchanged.

## Pin assignment (decided with the tech lead; bench-checked on the real board 2026-12-11)

The pins come from the Zephyr board files (`boards/nxp/frdm_mcxn947/*.dtsi`, `*-pinctrl.dtsi`). Only pins that no enabled board peripheral, LED or button uses were chosen. The application disables three peripherals it does not use, `flexcomm3_lpi2c3`, `i3c1` and `sai1`, to free mikroBUS pins.

| Function | Pins |
|---|---|
| SPI (LPSPI1) | MOSI P0_24 (D11), SCK P0_25 (D13), MISO P0_26 (D12). The board's hardware CS (FC1_P3 on P0_27) is dropped from the pinmux. |
| Chip selects, GPIO, active low | CS1 P0_27 (D10), CS2 P4_0 (D14), CS3 P4_1 (D15), CS4 P1_3, CS5 P3_22, CS6 P3_23 |
| Safety/alarm DIs (NC) | DI1 P0_14, DI2 P0_22, DI10 P0_15, DI11 P0_28, DI12 P0_29, DI13 P0_30, DI14 P0_31, DI15 P1_23 |
| Equipment DIs (NO) | DI3 P1_0, DI4 P1_1, DI5 P1_16, DI6 P1_17, DI7 P3_19, DI8 P3_20, DI9 P3_21 |
| DI16 | spare, no pin |

Each DI is `GPIO_ACTIVE_LOW | GPIO_PULL_UP`: the optocoupler pulls the pin low when its contact carries current, so logical 1 means "energised". An open contact, a broken wire or lost field supply reads 0, which on the normally closed channels is the alarm state.

**Bench check, 2026-12-11** (a separate test application, outside the repo):
- All 15 DI pins follow the internal pull and read low when jumpered to GND.
- P1_0, P1_1 and P1_16 also have board pull-ups; a closure to GND still reads low on them.
- All six chip selects verified: one MAX31865 with a 3-wire PT100 moved to each CS in turn, each returned `0xD0` (config register) 3/3 times, confirming both MOSI and MISO end-to-end. Reading spread 109.4–110.0 Ω (24.5–26 °C), consistent with room temperature.
- PT100 open-lead fault: RTD+ lead pulled returned `RTD-low-threshold` fault on every read; lead reconnected cleared the fault on the next read.
- Reference resistor confirmed as 430 Ω (marked `431` on the module; linear approximation ~25 °C vs. read 109.5 Ω).

## Files to create or change

- `firmware/app/boards/frdm_mcxn947_mcxn947_cpu0.overlay`: sensor section rewritten. The S-153 comment is corrected for the new pins; the S-153 nodes are unchanged.
- `firmware/app/dts/bindings/tank,digital-inputs.yaml` (new): input-only binding for the optocoupler channels (`gpios`, `channel`).
- `docs/stories/S-154-frdm-sensor-overlay.md` (this file), `docs/stories/README.md` row, `PROJECT-STATUS.md`, `CHANGELOG.md`.

## Interfaces touched

None. `interfaces/` is unchanged. The `channel` property refers to the signal list's channel numbers and does not redefine them.

## Acceptance criteria

1. `west build -b frdm_mcxn947/mcxn947/cpu0 firmware/app` configures, compiles and links, with the six MAX31865 nodes, the 15 DI nodes and both S-153 chosen nodes resolving.
2. `west build -b native_sim/native/64 firmware/app` still builds.
3. No DI pin is shared with another DI, a chip select, the link UART, an enabled board peripheral, an LED or a button.
4. No node or property describes an output to any field or safety-chain conductor.
5. `&spi1`, `&i2c0`, `MCXN947_SPI1_*` and the AD4111 node are gone.

## Test plan

- Build both targets in WSL2 (Zephyr 4.5.0, SDK 1.0.1) and inspect the generated devicetree for the six `maxim,max31865` nodes, `cs-gpios`, the `tank,digital-inputs` children and the chosen nodes. ✓ Both targets build; `native_sim` and FRDM targets resolve.
- Bench: the 2026-12-11 pin check above. ✓ All 15 DI pins, all 6 CS pins, PT100 room-temperature read and open-lead fault tested and working.
- CI builds `native_sim` only, so the FRDM build is a local check.

## Out of scope

- The 4-20 mA level inputs and their devicetree (a later story).
- GPIO/SPI driver glue that feeds the measurement and safety modules from these nodes (a later story).
- Any change to S-153's link or flash configuration, to `firmware/src/safety/` or to `interfaces/`.

## Open questions `[Confirm]`

1. EE: is a pull-up fitted on the optocoupler board, or does each input rely on the FRDM's internal pull-up as the overlay assumes?
2. ✓ **MAX31865 reference resistor: 430 Ω, 3-wire, confirmed by bench.** (Validation report, finding 4.)
3. EE: CS1 on P0_27 shares the green LED (disabled in software). Bench, 2026-12-11: the LED lights only while CS1 is asserted, tens of microseconds per read, and does not disturb the reading. No clean alternative pin exists on the headers. Recommendation: keep CS1 on P0_27, and remove the LED's resistor on the production board if the faint glow is unwanted.

## PR checklist notes

Title `feat(firmware): fix the FRDM sensor overlay for the real mcxn947 board (S-154)`, branch `feature/S-154-frdm-sensor-overlay`, `Closes #324`, `safety` label.
