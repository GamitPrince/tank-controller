# S-170: Read the contacts on the real board

**Story ID:** S-170
**GitHub issue:** #364 (labels `story`, `firmware`, `safety`)
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1, read-only. Every pin is set up as an input and nothing is ever driven. The hardwired safety chain works by itself; this story only reads its status contacts. No new signal.
**Review flags:** `safety` label. **The EE (@gamitriyan-del) must approve**: the pin reader is in `firmware/src/safety/` (CODEOWNERS). `interfaces/` is not changed.

---

## Goal

The records of the real FRDM carry the true state of the 15 contacts, read from their pins.

Today the application sets up all 15 contacts but never reads a pin, so every record says `fault` for them. S-154 described the pins. S-022, S-031 and S-033 wrote the code that turns samples into a state. This story connects the two.

---

## Decisions already made

| Decision | Source |
|---|---|
| 15 of 16 channels. 1, 2 and 10 to 15 are normally closed with 200 ms debounce, 3 to 9 normally open with 5 s | EE and tech lead, 20 Nov 2026; `interfaces/signals-v1.yaml` |
| Code that reads the safety inputs is in `firmware/src/safety/` and only reads | ADR-0003 decision 8 |
| One record per second. Digital inputs are read independently of it, with a 10 ms response target | ADR-0003 amendment 4 |
| The pins: active low with pull-up, so 1 means "current flows, contact closed" | S-154 |
| A contact without a confirmed state is `fault`; one that is no longer sampled turns `stale` | S-022, S-058 |
| A changed contact is sent at once with the next record | S-065 |

## Decisions proposed here

1. **Only the 15 contacts.** The six PT100s get their own story. The 4-20 mA inputs wait for the EE's pins.
2. **One pin reader for all 15 channels, in `firmware/src/safety/`.** It reads the pin of a contact's own channel and hands the level to the existing contact code. It can do nothing else. The equipment contacts share it, as the P1-27 spec foresaw. GitHub then asks for the EE's approval now and for every later change to it.
3. **A thread of its own samples all contacts every 10 ms,** at a higher priority than the scan. It polls instead of using interrupts: a chattering contact cannot flood the processor, and steady samples keep a state live. The signal list's 50 ms and 1,000 ms stay the slowest rates allowed and still set how long a state counts as live.
4. **A pin that cannot be set up or read feeds nothing.** Its contact stays `fault`, or turns `stale` after 400 ms (safety and alarm) or 9 s (equipment). It never reads as healthy. The other contacts go on, the application still starts, and the reason is logged once.
5. **Each confirmed change is logged on the console** with its signal ID, so a contact can be checked without a broker.

After every start the contacts are `fault` until their debounce has passed: about 1 record for the safety and alarm contacts, 5 to 6 for the equipment contacts.

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/src/safety/digital_inputs.c`, `.h` | New. Sets the pins up as inputs, samples one contact |
| `firmware/src/app/contact_sampler.c`, `.h` | New. The 10 ms thread and its counters |
| `firmware/src/app/tank_app.c`, `.h` | Starts and stops the thread |
| `firmware/app/src/main.c`, `Kconfig`, `firmware/cmake/tank_app_sources.cmake` | Use both |
| `firmware/src/record/scan_service.c` and its test | Added during the work, see "Result" |
| `firmware/app/dts/bindings/vendor-prefixes.txt` | New. Names our `tank` prefix, which Zephyr's test runner requires |
| `firmware/tests/safety_digital_inputs/`, `firmware/tests/app_contact_sampler/` | New tests |
| `firmware/tests/app_tank_app/` | One test from a contact to the flash log |
| `firmware/bench/README.md` | The ground-wire check |
| `AGENTS.md` section 10, `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` | Updated in the same PR |

One pull request, about 600 to 700 lines with tests and documents. It is not split, so that the EE sees the reader together with its bench result.

---

## Interfaces touched

None. The signal IDs, channels, contact senses and debounce times are read from `interfaces/signals-v1.yaml` as before.

---

## Acceptance criteria

1. Each of the 15 channels follows its own pin and no other. A loose wire reads as alarm on channels 1, 2 and 10 to 15, and as not running on 3 to 9.
2. A change shorter than the debounce is not reported. One that holds is confirmed after the debounce, at most one sample late.
3. A pin that cannot be read never reads as healthy, and the other contacts go on.
4. Every pin is set up as an input, and no code drives one.
5. **Bench, nothing connected:** the eight safety and alarm contacts read alarm and the seven equipment contacts read not running, all with quality `good`.
6. **Bench, six wires:** each contact changes when its wire goes to ground and changes back when it is released, and no other contact changes. A change reaches the broker within 2 s (safety and alarm) or 7 s (equipment).
7. **Bench, 10 minutes while sending:** no gap between two samples is longer than 50 ms. The longest gap and the number of late samples are recorded. No skipped scans and no errors.
8. CI passes with the 80 % coverage gate, and the FRDM image builds.

---

## Test plan

1. `native_sim` with ztest and Zephyr's simulated pins: criteria 1 to 4, and a contact change that appears in the logged records.
2. Bench on the real board with USB power, a ground wire in place of the optocoupler board, and the test broker of S-164. Wired: channels 1, 2, 12 and 15 (safety and alarm), 5 and 7 (equipment).
3. **Still needed afterwards:** the EE's test with 24 V through the optocoupler board (P1-05, P1-09). The ground wire does not replace it. Its record stays private.

---

## Result (24 Dec 2026)

**Bench**, on the real board with USB power and a ground wire in place of the optocoupler board:

| Criterion | Result |
|---|---|
| 5. Nothing connected | The eight safety and alarm contacts read alarm and the seven equipment contacts not running, all `good` |
| 6. Six wires | Each wire changed its own contact both ways, and no other: A2 (channel 1), A3 (2), D2 (12), D3 (15), mikroBUS PWM (7) and RX (5). The slowest change reached the broker after 1.2 s (safety and alarm) and 5.9 s (equipment) |
| 7. While sending | 35 minutes: longest gap between two samples 11 ms, no late sample, no skipped scan, no errors. None of the 2,137 records since the start is missing, although the broker was stopped twice |

The other nine pins have only been seen open. The EE's 24 V test covers them.

**Tests:** all 292 tests pass on `native_sim`, 16 of them new. Broken versions of the pin reader (inverted level, wrong channel, ignored read error, pin not set up, pin also an output) each fail a test. The FRDM image uses 472,032 bytes of flash and 144,536 bytes of RAM (44 %).

**Added during the work:** `scan_service.c` reads the scan's time after it gets the input lock. Before, a contact sampled while the scan waited for the lock was newer than the scan, so its age wrapped around and the record called it `stale`. This could not happen until now, because nothing sampled the inputs.

**Size:** larger than planned, because of the tests.

---

## Found while writing this spec, not changed here

**An alarm contact that flickers can read as healthy.** `level_switch.h` says a contact that never settles is not shown as live. The code does show it as live, because every sample that matches the last confirmed state refreshes it. Checked by running that code: a normally closed contact that was healthy, then stayed open except for a 10 ms closure every 150 ms, read "healthy" and live for the whole 10 s. With 230 ms between closures the alarm came after 210 ms.

A loose terminal can behave like this. The error is in `firmware/src/safety/`, so it needs its own story and the EE's approval. Proposed as S-171.

---

## Out of scope

The PT100s and the 4-20 mA inputs. Any output. Alarm rules. Feeding the watchdog from the new thread (S-151). Changes to the overlay's pins, the signal list or the contact code of S-022.

---

## Open questions `[Confirm]`

1. EE: does the optocoupler board have its own pull-ups (S-154, question 1)? The FRDM's internal pull-ups are used either way.
2. EE: how must a flickering contact read (see above)?

---

## PR checklist notes

Title `feat(firmware): read the contacts on the real board (S-170)`, branch `feature/S-170-frdm-contacts`, `Closes #364`, `safety` label. The PR must say that the EE's 24 V test is still to be done.
