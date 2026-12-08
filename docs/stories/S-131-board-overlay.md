# S-131: FRDM board overlay and real hardware integration

**Story ID:** S-131 (P1-10 on original story card)  
**GitHub issue:** #282  
**Component:** firmware (hardware scope in pr-policy)  
**Phase check:** Phase 1. Hardware integration; proves no write path to safety chain.  
**Review flags:** EE approval required (CODEOWNERS: `firmware/app/boards/`). Safety-related story, needs `safety` label.

---

## Goal

Create the FRDM-MCXN947 board overlay (`firmware/app/boards/frdm_mcxn947.overlay`) with the EE-provided pin configuration, enabling real SPI reads (PT100s via MAX31865, radar and pressure via AD4111) and real GPIO input reads (all 16 digital channels). Prove that the firmware has no write path to the hardwired safety chain.

---

## Decisions already made

- Controller = NXP FRDM-MCXN947 evaluation board (ADR-0002).
- Pin configuration confirmed by EE on 2026-12-08:
  - **J1:** cs1-1, cs2-11, cs3-9, cs4-13, cs5-5, cs6-15, DI2-6, DI3-10, DI4-16
  - **J2:** DI1-2, DI5-13, DI14-3, DI15-5, MOSI-8, MISO-10, SCK-12
  - **J3:** DI6-1, DI7-3, DI8-5, DI9-7, DI10-9, DI11-11, DI12-13, DI13-15, P3V3-4, PTV0-10, GND-12
  - **J4:** AI-2, AI-4
- Zephyr board overlay format (`.overlay` file, applied to `native_sim` mock and `frdm_mcxn947` real board).
- SPI shared bus: SCK, MOSI, MISO on J2 (pins 12, 8, 10 respectively); six independent chip selects for MAX31865 (cs1–cs6) and two AD4111 channels (cs1 = radar, cs2 = pressure, etc.).
- 16 GPIO digital inputs (DI1–DI16) on J2 and J3; optocoupler 24 V DC inputs with 200 ms debounce (safety/alarm) or 5 s debounce (equipment status).
- Phase 1 firmware layers (hardware, measurement, record, communications) already built on `native_sim`; this overlay brings them to real hardware.
- Safety reads are input-only: `firmware/src/safety/` reads status from GPIO, never writes to any control output.

---

## Decisions made in this story

1. **Board overlay file:** `firmware/app/boards/frdm_mcxn947.overlay` — Zephyr devicetree syntax, defines SPI bus, GPIO inputs, and hardware resources.
2. **SPI master on LPSPI0 or LPSPI1** (confirmed by EE): six chip selects (cs1–cs6) for MAX31865 and AD4111.
3. **GPIO input mode:** All 16 channels set to input with appropriate debounce and pull-up/pull-down per channel type (normally-closed vs. normally-open).
4. **No writes to safety chain:** Grep `firmware/app/boards/frdm_mcxn947.overlay` and all board-dependent code confirms no output to any hardwired safety signal (high-high trip, low-low heater cut, over-temp trip, emergency stop, fire/gas, pump dry-run watchdog).
5. **Test on real board:** Boot firmware on FRDM with the overlay, read all 16 digital inputs and all 6 PT100s, verify values and no crashes. Test records kept private (EE).

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/app/boards/frdm_mcxn947.overlay` | New board overlay (Zephyr devicetree syntax) with pin mappings from EE |
| `firmware/app/boards/frdm_mcxn947_defconfig` | New board defconfig if needed (usually auto-generated) |
| `firmware/app/boards/native_sim.overlay` | Update with same SPI/GPIO structure for mock (optional, if not already present) |
| `docs/stories/S-131-board-overlay.md` | This spec (new) |
| `CHANGELOG.md` | New entry under `[Unreleased]` |
| `docs/stories/README.md` | New row for S-131 |

No change to `firmware/src/` application code; the overlay only configures the hardware resources.  
No Alembic migration.  
No CI change (firmware CI already builds for `native_sim`; real board testing is off-CI).

---

## Interfaces touched

None. No change to `interfaces/signals-v1.yaml`, `records.cddl` or any shared schema.

---

## Acceptance criteria

1. `firmware/app/boards/frdm_mcxn947.overlay` exists and passes Zephyr's devicetree syntax check (`west build` with `-b frdm_mcxn947` succeeds or fails only on missing toolchain, not on overlay).
2. All six MAX31865 chip selects (cs1–cs6) are defined in the overlay, one per PT100 channel.
3. All 16 GPIO input channels (DI1–DI16) are defined with correct debounce (200 ms for safety/alarm, 5 s for equipment status).
4. AD4111 analog inputs are defined on the SPI bus (radar level on channel 1, pressure on channel 2).
5. Grep confirms no write to any safety-chain signal (high-high trip, low-low heater cut, over-temp trip, e-stop, fire/gas, pump dry-run, watchdog reset).
6. `firmware/src/` does not change; only the overlay configures hardware.
7. CHANGELOG.md updated.
8. docs/stories/README.md updated with S-131 row.
9. Test record (boot on real FRDM, read all inputs, sensor values logged) recorded privately by EE; test results reported to tech lead.

---

## Test plan

- **Off-CI bench test:** Boot firmware on real FRDM with the overlay, run sensor reads for all 16 digital inputs and all 6 PT100s, verify no faults and values in expected range. Test record kept private (EE).
- **On-CI check:** `west build -b native_sim` and `west build -b frdm_mcxn947` both succeed on syntax (or fail only on missing toolchain, not overlay issues). No coverage impact (overlay is configuration, not code).

---

## Out of scope

- Real SPI and GPIO device drivers (already implemented in `firmware/src/drivers/`; this story only configures the pins).
- Safe-state idle sequence after watchdog reset (board bring-up, deferred with EE pin assignment).
- Enclosure design and manufacturing (EE owns).
- Over-temperature trip and emergency stop wiring (confirmed not routed to this board in Phase 1).

---

## Open questions

None; pin configuration confirmed by EE on 2026-12-08.

---

## PR checklist notes

- [ ] Title: `feat(firmware): FRDM board overlay with EE pin configuration (S-131)`
- [ ] `Closes #282`
- [ ] `safety` label applied (ADR-0002, safety reads configuration).
- [ ] EE approval (CODEOWNERS on `firmware/app/boards/`).
- [ ] No secrets or private data committed.
- [ ] `CHANGELOG.md` updated.
- [ ] `docs/stories/README.md` updated.
- [ ] Overlay syntax passes Zephyr validation.
- [ ] Test record filed privately (EE).
