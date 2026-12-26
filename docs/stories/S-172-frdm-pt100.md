# S-172: Read the PT100 temperatures on the real board

**Story ID:** S-172
**GitHub issue:** #368 (labels `story`, `firmware`)
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1, read-only. The six chip selects talk to the temperature converters and nothing else. Comparing the two sensors of a pair stays Phase 2. No new signal.
**Review flags:** one approval from a collaborator other than the author. No `safety` label: these temperatures are not part of the hardwired safety chain, and nothing in `firmware/src/safety/` changes. The EE is asked to confirm the electrical values under "Open questions".

---

## Goal

The records of the real FRDM carry the true product temperatures, read once a second from the six PT100s through their MAX31865 converters.

Today the application sets up the six sensors but never reads a converter, so every record says `unconfigured` for signals 2001 to 2006. S-154 described the pins. S-032 wrote the code that turns a converter's raw answer into a temperature or a fault. This story connects the two.

---

## Decisions already made

| Decision | Source |
|---|---|
| Six 3-wire PT100s, each with its own MAX31865 and chip select on one shared SPI bus | EE, 20 Nov 2026; `interfaces/signals-v1.yaml` |
| The pins, and a reference resistor of 430 ohm | S-154, checked on the bench |
| One reading per second | ADR-0003 amendment 4 |
| Valid range 0 to 200 °C. Outside it, the value is sent and flagged `out-of-range` | Tech lead, 26 Nov 2026 |
| A failed sensor is `fault` and sends no value. It is never replaced by another one | S-032; `AGENTS.md` section 7 |

## Checked on the real board first (24 and 26 Dec 2026)

One converter with a PT100 was connected to CS1. A throwaway test program, not in the repository, showed:

| Question | Answer |
|---|---|
| Does the sensor work? | Yes: 109.2 ohm, 23.7 °C, steady within 0.1 °C |
| Do all six chip selects work? | Yes, but only with the chip-select pin given directly. Zephyr's SPI driver refuses numbers 5 and 6, because the board's SPI unit has only four of its own |
| Are short transfers reliable? | Not with DMA, which Zephyr uses by default here: settings came back wrong and the board crashed. Without DMA, 100 of 100 were right |
| How long does a measurement take? | 63 ms with the 50 Hz filter, 52.5 ms with the 60 Hz filter. A round with all six takes 83 ms |
| What if a measurement did not run? | **The converter gives its old value again.** Its settings register shows whether one is still running |
| What does an empty chip select read? | Zeros |
| What does a broken wire do? | The wire at F+ and RTD+: a fault in every reading. RTD- or F- alone: nothing, the temperature stays right, because this module joins the two and one wire is enough. Both out: a fault |
| What does a loose wire do? | **It can look healthy.** Between two faults, five readings had no fault flag but were 2 to 9 °C too high, each within 3 seconds after a fault. While a wire was being loosened, up to five readings in a row were wrong before the first fault, one by 59 °C (91 instead of 32 °C) |

---

## Decisions proposed here

1. **Our own small SPI reader instead of Zephyr's MAX31865 driver.** ADR-0003 expected to use the ready-made one. It cannot use chip selects 5 and 6 on this board, does not check for broken wires, does not say what is wrong, would report an old value as new, and with our settings calculates about 6 °C too little at 200 °C. The code of S-032 needs the raw answer anyway.
2. **One round per second reads all six at the same time:** switch the sensor current on, look for broken wires, measure, read, switch the current off. The current is on for 8 % of the time, so it hardly warms the sensor. Left on, it added about 0.2 °C within 12 seconds in air.
3. **A value counts only when the converter proves it is new.** The measurement was seen to start and to end, and the converter still has our settings. Otherwise the sensor is `fault`. A converter that lost its settings, for example after a short power loss, gets them again in the next round.
4. **Below -50 °C or above 300 °C is `fault`,** because no product temperature can be there. Between these limits and the valid range the value is sent as `out-of-range`.
5. **After a fault, a sensor stays `fault` until it has been without one for 10 seconds.** This covers the wrong readings between two faults, as S-171 does for a flickering contact.
   **A jump of more than 2 °C within a second is a fault too** (added after the bench test, tech lead, 26 Dec 2026). This covers the wrong readings before the first fault. In the bench recording it leaves one wrong value, 1.5 °C too high. A sensor held in the hand changed by at most 0.34 °C within a second.
6. **50 Hz filter,** for the mains frequency in India.
7. **SPI without DMA** on this board.
8. **A thread of its own,** below the contacts and the scan in priority, so a slow converter delays neither. A sensor that changes between good and faulty is logged once on the console, with the reason.

**What stays open:** a loose wire that never quite opens adds its resistance to the sensor's, and 0.4 ohm reads 1 °C too high. With three wires no converter can tell this from a warmer sensor. Only comparing the two sensors of a pair would show it, and that is Phase 2.

**The cable counts too, with the wiring of the tested module.** Its F+ and RTD+ are joined, and the sensor's two equal wires are at RTD- and F-. The converter then cannot measure the cable's resistance, although it is set to three wires, so a long cable reads too warm. The converter's datasheet wants the two equal wires at F+ and RTD+, not joined on the module. See question 3.

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/src/hardware/max31865_spi.c`, `.h` | New. One round with all converters over SPI |
| `firmware/src/measurement/product_temperature.c`, `.h`, `firmware/tests/product_temperature/` | The 10 seconds after a fault, and tests |
| `firmware/src/app/temperature_sampler.c`, `.h` | New. The one-second thread and its counters |
| `firmware/src/app/tank_app.c`, `.h` | Starts and stops the thread |
| `firmware/app/src/main.c`, `Kconfig`, `firmware/cmake/tank_app_sources.cmake` | Use both |
| `firmware/app/boards/frdm_mcxn947_mcxn947_cpu0.overlay`, `.conf` | Filter and limits of the six converters. SPI on, its DMA off |
| `firmware/tests/hardware_max31865_spi/`, `firmware/tests/app_temperature_sampler/` | New tests, the first with a simulated converter |
| `firmware/tests/app_tank_app/` | One test from a sensor to the flash log |
| `firmware/bench/README.md` | The PT100 check |
| `AGENTS.md` section 10, `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` | Updated in the same PR |

One pull request. Planned were 700 to 900 lines with tests and documents; it became about 2,000, more than half of them tests.

---

## Interfaces touched

None. Signal IDs, chip selects, ranges and rates are read from `interfaces/signals-v1.yaml` as before.

---

## Acceptance criteria

1. Each chip select feeds its own signal (CS1 is 2001, CS6 is 2006) and no other.
2. A connected sensor is in every record with its temperature and quality `good`, at most 1.1 s old.
3. A missing converter, or one that stops answering, is `fault` without a value. The others go on, and it recovers by itself.
4. A measurement that did not run or did not finish is never reported as a new value.
5. **Bench:** the wire at F+ and RTD+, taken out, gives `fault`. So do RTD- and F- together. With only one of these two out, the temperature stays right (changed after the bench test, tech lead, 26 Dec 2026). No record between the first fault and 10 seconds after the last one shows this sensor as `good`. Then it is `good` again. While a wire is loosened, no two `good` records in a row are more than 2 °C apart.
6. **Bench:** the converter's chip-select wire, moved from CS1 to CS2 to CS6, gives the temperature in the right signal each time.
7. **Bench, 10 minutes while sending:** no false fault, no skipped scan, and the contacts still have no late sample.
8. CI passes with the 80 % coverage gate, and the FRDM image builds.

---

## Test plan

1. `native_sim` with ztest and a simulated converter on a simulated SPI bus: criteria 1 to 4, all fault flags, the 10 seconds after a fault, and a temperature that appears in the logged records. Broken versions of the reader must each fail a test.
2. Bench on the real board with USB power, one converter with a PT100, and the test broker: criteria 2, 3 and 5 to 7.
3. The accuracy of ±2.0 °C is not proven here. That needs a reference thermometer (P1-25).

---

## Bench results (26 Dec 2026)

Real board, USB power, one converter with a PT100, the test broker of `firmware/bench/`. The values are from the records that reached the broker.

| Criterion | Result |
|---|---|
| 2 and 7: 18 minutes untouched while sending | All 1,080 readings `good`, 0.5 s old. No scan skipped, no late round, no late contact sample, no record missing. A round takes 83 ms |
| 3: no converter on five chip selects | `fault` without a value in every record |
| 5: the wire at F+ and RTD+ out, three times | `fault`, and `good` again after the wire was back |
| 5: RTD- and F- out, twice | `fault`, and `good` again after the wires were back |
| 5: only RTD- out, then only F- out | The temperature stays right and follows a hand on the sensor (26.4 to 29.0 °C and 30.6 to 32.2 °C) |
| 5: the 10 seconds after a fault | The shortest fault gave 10 records with `fault`, then `good` again |
| 5: loosening wires, before the jump rule | While RTD- and F- came out, six wrong records were `good`: 49 instead of 25 °C once, and 33 to 91 instead of 32 °C five times |
| 5: loosening the wire at F+ and RTD+ slowly, with the jump rule | One record was 1.9 °C too low and `good`. Then the converter noticed the fault itself. **So the jump rule has not had to act on the board yet.** A test feeds it the wrong values of the row above |
| 6: chip-select wire moved to all six pins | The temperature came in signals 2001 to 2006 in turn, and only there |

The board was started 14 times during the wire moves, and the records of each start arrived without a gap. The new thread used at most 536 of its 2,048 bytes of stack.

---

## Out of scope

The 4-20 mA inputs (the EE's pins are still missing). Comparing or averaging sensors. Calibration. Any output. Changes to the pins or the signal list.

---

## Open questions `[Confirm]`

1. EE: is 50 Hz right for the site's mains?
2. EE: are -50 °C and 300 °C right as the limits for `fault`? Can the product's temperature change by more than 2 °C within a second at any sensor, for example when the tank is filled?
3. EE: how are the six modules at the site wired and set? The tested one has a 430 ohm resistor and the wiring described under "The cable counts too". For the datasheet's wiring, a broken wire at RTD+ needs a new test, because its reading is then unpredictable without an extra 10 Mohm resistor.

---

## PR checklist notes

Title `feat(firmware): read the PT100 temperatures on the real board (S-172)`, branch `feature/S-172-pt100-temperatures`, `Closes #368`. S-171 (PR #367) changes some of the same documents, so `develop` is merged into this branch once #367 is in.
