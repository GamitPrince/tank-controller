# S-175: Read the 4-20 mA level inputs through the AD4111

**Story ID:** S-175
**GitHub issue:** #375 (labels `story`, `firmware`)
**Status:** written and tested with a simulated chip. **Not yet tried with a real AD4111**, because there is none at hand.
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1, read-only. Two currents are measured and nothing is driven. Comparing radar with pressure level stays Phase 2. No new signal.
**Review flags:** one approval from a collaborator other than the author. No `safety` label: nothing in `firmware/src/safety/` changes, and these two currents are not part of the hardwired safety chain. The EE is asked to confirm the points under "Open questions".

---

## Goal

The records of the FRDM carry the true loop currents of the radar and the pressure level transmitter, in mA, and a broken loop shows as `fault`.

Until now nothing read these inputs, so every record said `unconfigured` for signals 1001 and 1002. S-034 wrote the code that judges a loop current. This story gives it readings from the AD4111, as ADR-0003 decision 9 describes.

**History:** the story began with a simple 4-20 mA to voltage converter and the FRDM's own analog input, because there is no AD4111 yet. On 28 Dec 2026 the tech lead dropped that way: its parts were not available. None of its code is left. One finding is worth keeping: an open analog input of the FRDM can read like a healthy current.

---

## Decisions already made

| Decision | Source |
|---|---|
| Signal 1001 is the radar level (channel 1), 1002 the pressure level (channel 2). Each is reported on its own | EE, 20 Nov 2026; `interfaces/signals-v1.yaml` |
| The AD4111 is read by a small SPI module of our own in the hardware layer | ADR-0003 decision 9 |
| The controller sends the current in mA. Level % and volume are computed in the cloud | ADR-0004 decision 10; S-034 |
| Valid range 4 to 20 mA. Outside it the value is sent and flagged `out-of-range` | `interfaces/signals-v1.yaml` |
| Below 3.6 mA or above 21 mA is `fault` and sends no value | S-034, `[Confirm]` with the EE |
| The inputs are read every 100 ms | ADR-0003 amendment 4 |

## Found in the sources (28 Dec 2026)

| Question | Answer | Source |
|---|---|---|
| Does Zephyr 4.5.0 have a driver? | Only for the AD4114, a related chip | `adc_ad4114.c` |
| What is full scale? | **50 mA**, from the chip's 50 ohm resistor and its 2.5 V reference. S-034 assumed 25 mA `[Confirm]`, which would have halved every value | AD4111 datasheet |
| Which range is specified? | -0.5 to 24 mA | Same |
| Can both loops be read every 100 ms? | Yes. At 25 conversions a second one takes 40 ms and suppresses 50 and 60 Hz hum by 62 dB. Both take 80 ms | Same |
| Can it share the bus with the PT100 converters? | Yes. It uses SPI mode 3 and they use mode 1, and Zephyr's driver sets the clock before it selects a chip | `spi_mcux_lpspi.c` |

Datasheet: https://www.analog.com/media/en/knowledge-bundles/ad4111.md

---

## Decisions proposed here

1. **One loop after the other, each started anew.** Only the channel to be read is switched on. If a round is held up, it reads a later value of the same loop, never the other loop's value or an old one.
2. **The chip's channel registers 1 and 2 are used,** so the channel number in its answer is the number in the signal list. A wrong number is an error, not a value.
3. **Every transfer has a checksum.** A missing chip, a loose data wire or interference then cannot look like a current.
4. **The settings are read back in every round.** If the chip lost its power or a setting changed, that round gives no value for either loop, and the next round sets the chip up again.
5. **The factory calibration is kept.** The AD4111 is calibrated for its current inputs when it is made.
6. **After a fault, a loop stays `fault` until it has been without one for 10 seconds,** as for the PT100s (S-172).
7. **A thread of its own,** below the contacts and the scan in priority, as in S-172. A loop that changes between good and faulty is logged once on the console. A record carries values that are one round old, about 0.1 s.
8. **Pins `[Confirm]`:** the chip shares SCK, MOSI and MISO with the PT100 converters. Its chip select is D6 (P1_2), which is free: it is otherwise the blue LED, which the application does not use. Radar is on the chip's input 0, pressure on input 1. All of this is in the board's overlay.

---

## Electrical points for the EE

1. **24 V straight across a current input destroys the chip.** The inputs take at most 50 mA through about 60 ohm. Each loop needs protection, for example against a shorted transmitter.
2. The negative side of each input goes to the AD4111's analog ground, so both loops share it.
3. The supply can be 3.3 V for both the analog and the digital side.
4. The chip's outputs GPO0 and GPO1 stay off and must not be connected.

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/src/hardware/ad4111_spi.c`, `.h` | New. Sets the chip up and measures both loops in one round |
| `firmware/src/hardware/ad4111.h` | Full scale is 50 mA |
| `firmware/app/dts/bindings/tank,ad4111.yaml` | New binding for the chip and its two loops |
| `firmware/src/measurement/loop_level.c`, `.h` | The 10 seconds after a fault |
| `firmware/src/app/level_sampler.c`, `.h` | New. The 100 ms thread and its counters |
| `firmware/src/app/tank_app.c`, `.h` | Starts and stops the thread, shows its counters |
| `firmware/app/src/main.c`, `Kconfig`, `firmware/cmake/tank_app_sources.cmake` | Use both |
| `firmware/app/boards/frdm_mcxn947_mcxn947_cpu0.overlay` | The chip and its chip select |
| `firmware/tests/` | New tests with a simulated AD4111 and for the thread; changed ones for `loop_level`, `ad4111` and `app_tank_app` |
| `firmware/bench/README.md` | How to check the real chip |
| `AGENTS.md` sections 5 and 10, `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` | Updated in the same PR |

One pull request. It is above the 300-line guide, as S-172 was: more than half are tests, and the parts are of no use apart.

---

## Interfaces touched

None. Signal IDs, channels, ranges and rates are read from `interfaces/signals-v1.yaml` as before.

---

## Acceptance criteria

1. Each loop feeds only its own signal: input 0 only 1001, input 1 only 1002.
2. A missing chip, a wrong chip, a garbled transfer, lost power, changed settings and a conversion that does not end give `fault` without a value. After the cause is gone, the chip is set up again by itself.
3. A failed or late measurement is never reported as a new value, and never under the other signal. A loop that is no longer read becomes `stale` (S-034).
4. 3.8 mA and 20.5 mA are `out-of-range` with their value. 3.5 mA and 21.5 mA are `fault` without one. No record between a fault and 10 seconds after it says `good`.
5. A round fits into 100 ms, also with the slowest clock the chip may have.
6. CI passes with the 80 % coverage gate, and the FRDM image builds.

**Left for the end of Phase 1** (tech lead, 28 Dec 2026): the test with a real AD4111 comes after the backend is complete, AWS included. It is not part of this pull request and is tracked in `PROJECT-STATUS.md`:

7. **Bench:** at 4, 8, 12, 16 and 20 mA the record is within 0.1 mA of a multimeter in the loop, with quality `good`.
8. **Bench:** a broken loop, and a chip without power, are `fault` and recover by themselves.
9. **Bench, 10 minutes at a fixed current while sending:** no false fault, no skipped scan, no late contact sample, and the PT100s on the same bus still read right.

---

## Test plan

1. `native_sim` with ztest and a simulated AD4111, written from the datasheet and not from the driver: its registers, checksums, reset, reference and conversion times. It covers criteria 1 to 5, together with the tests of the thread, of `loop_level` and of the whole application. Broken versions of the code must each fail a test.
2. The FRDM image on the real board **without** an AD4111: both levels are `fault`, and the PT100s, contacts and scans work as before. **Done on 28 Dec 2026,** one minute with one PT100 on CS1 and no broker: both levels `fault` (error -77) in all 600 rounds, the PT100 read 23 °C, no round late, no scan skipped.
3. With an AD4111, criteria 7 to 9, as in `firmware/bench/README.md` section 10.

---

## Out of scope

Level % and volume, and the transmitters' ranges in metres (cloud, S-035 and S-085). Comparing radar with pressure level. Calibration for each board. Input protection for the site. Any output.

---

## Open questions `[Confirm]`

1. **EE:** is D6 (P1_2) right for the AD4111's chip select? The pin list of 8 Dec 2026 has none. It names J4 pins 2 and 4 for the 4-20 mA inputs, which are analog pins and not needed with this chip.
2. **EE:** is radar on current input 0 and pressure on input 1?
3. **EE:** how are the inputs protected, and what supplies the chip?
4. **EE:** do both transmitters signal a failure below 3.6 mA and above 21 mA (NAMUR NE43)? Open since S-034.

---

## PR checklist notes

Title `feat(firmware): read the 4-20 mA level inputs through the AD4111 (S-175)`, branch `feature/S-175-frdm-4-20ma`, `Closes #375`.
