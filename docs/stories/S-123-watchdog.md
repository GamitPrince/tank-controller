# S-123: FRDM Watchdog and Safe-State Reset

**Story ID:** S-123  
**Title:** FRDM Watchdog and Safe-State Reset  
**GitHub Issue:** #251 (populated after issue creation)

---

## Goal

Deliver the watchdog supervisor logic on the FRDM-MCXN947: track when the main scan thread last fed the watchdog, and decide whether the feed window has elapsed (so a hung scan thread is detectable). Per ADR-0003 safety layer rules, this is status-only bookkeeping—it holds no hardware handle and drives nothing. It is pure, host-testable logic in the same shape as the other read-only modules (e.g. `max31865.c` decode), taking the clock as a parameter.

The silicon watchdog that actually resets the MCU on a missed feed, and the safe-state idle sequence after reset, are wired in the FRDM board layer with the EE's pin mapping and the board overlay. That wiring is board bring-up, deferred the same way as the real SPI and GPIO input reads (which also wait on the EE's pin mapping); this supervisor is what that wiring feeds. This is the final firmware safety piece before bench FAT (Factory Acceptance Test).

---

## Phase Check

**Phase 1 ✓** — Watchdog is a safety-critical detector (read-only monitoring per ADR-0003 and ADR-0005). No Phase 2 or later features.

---

## Components

- `firmware/` — FRDM Zephyr application and watchdog module
- `firmware/src/safety/` — Watchdog code lives here (safety-critical path per ADR-0003)
- CI: `firmware/ci.sh` runs tests and coverage gate

---

## Review Flags

- **Safety-critical:** Watchdog belongs in `firmware/src/safety/`; EE approval required (CODEOWNERS). Label: `safety`.
- **Non-author collaborator approval:** PR requires 1 approval from `@prinz-assists` (QA owner, 26 Nov 2026 decision).

---

## Decisions Made (with ADR references)

1. **Supervisor is status-only** — ADR-0003 §"Four layers": safety-status reads in `firmware/src/safety/` only. The supervisor tracks feed timing and reports expiry; it holds no hardware handle and resets nothing. This matches how the codebase tests hardware-adjacent modules as pure logic on `native_sim` (e.g. `max31865.c` takes raw register bytes), with the actual driver wiring deferred to board bring-up.
2. **Pure, clock-as-parameter** — `tank_watchdog_*` take `now_ms` as an argument rather than calling the Zephyr clock, so the feed window and expiry are driven with fake times in unit tests with no waiting.
3. **Feed window default 30 s** — `TANK_WATCHDOG_DEFAULT_TIMEOUT_MS` = 30000. The scan loop feeds every 1 s (S-059), so 30 s is a wide margin that still catches a hung thread (tech lead, S-123). A single named constant (no magic number); the board layer programs the silicon watchdog to the same value.
4. **Scan loop feeds the supervisor** — `tank_scan_service` arms the supervisor on start (when the config gives a non-zero timeout) and calls `tank_watchdog_feed()` once per scan iteration, after the scan is taken. If a feed is missed (thread blocked, hangs, exception), the window elapses and `tank_watchdog_expired()` becomes true.
5. **Silicon reset deferred to board bring-up** — the real on-chip watchdog that resets the MCU on a missed feed, with `SYS_REBOOT_WARM` (tech lead + EE, S-123), and the safe-state idle sequence after reset, are wired in the FRDM board layer with the EE's pin mapping and the board overlay. There is no FRDM overlay yet (only `native_sim`), and the project defers real hardware-driver code the same way for SPI and GPIO.

---

## Files to Create or Change

**Create:**
- `firmware/src/safety/watchdog.c` — Supervisor logic
- `firmware/src/safety/watchdog.h` — API: `tank_watchdog_init/feed/expired/time_to_expiry`, `struct tank_watchdog`, `TANK_WATCHDOG_DEFAULT_TIMEOUT_MS`
- `firmware/tests/safety_watchdog/` — Twister test (`CMakeLists.txt`, `prj.conf`, `testcase.yaml`, `src/main.c`) with the fake-clock cases

**Change:**
- `firmware/src/record/scan_service.{c,h}` — Config gains `watchdog_timeout_ms`; the service owns a `struct tank_watchdog`, arms it on start and feeds it each scan
- `firmware/src/app/tank_app.c` — Pass `TANK_WATCHDOG_DEFAULT_TIMEOUT_MS` into the scan config
- `firmware/cmake/tank_app_sources.cmake` — Add `src/safety/watchdog.c` to the shared app sources
- `firmware/tests/record_scan_service/CMakeLists.txt` — Add `watchdog.c` to the scan-service test sources
- `CHANGELOG.md` — Record S-123
- `docs/stories/README.md` — Update story status table

---

## Interfaces Touched

**None** — Watchdog is internal (not part of CBOR record schema or cloud interface). It is a safety mechanism only. Device liveness and health are reported via S-122 health signals (boot count, uptime, thread state) if needed; watchdog resets are not directly signalled (the cloud detects them as a gap in records + new boot ID).

---

## Acceptance Criteria

1. ✓ Supervisor module at `firmware/src/safety/watchdog.c/.h` with `tank_watchdog_init`, `tank_watchdog_feed`, `tank_watchdog_expired`, `tank_watchdog_time_to_expiry` and `struct tank_watchdog`; pure logic, clock passed as a parameter.
2. ✓ `tank_watchdog_init` arms with a feed window and rejects NULL / zero timeout; feed rejects NULL and an unarmed supervisor.
3. ✓ `tank_watchdog_expired` is false before the window, true at and after it; `tank_watchdog_feed` resets the window; the unarmed/NULL cases are defined.
4. ✓ The scan service arms the supervisor on start (when the config gives a non-zero timeout) and feeds it once per scan iteration.
5. ✓ Feed window default is the named constant `TANK_WATCHDOG_DEFAULT_TIMEOUT_MS` (30 s); the app passes it into the scan config.
6. ✓ Unit tests with a fake clock cover all four functions and their boundaries; 80%+ line coverage on `firmware/src/safety/watchdog.c`.
7. ✓ CMake wiring: `tank_app_sources.cmake` and the `record_scan_service` test build `watchdog.c`; the new `safety.watchdog` Twister test builds and runs it.
8. ✓ CI passes: `firmware/ci.sh` runs ztest + Twister + gcovr; cppcheck and clang-format pass.
9. ✓ Silicon reset and safe-state idle sequence are called out as board bring-up (deferred with the FRDM overlay), not claimed as delivered here.

---

## Test Plan

**Unit tests** (`firmware/tests/safety_watchdog/`, suite `safety.watchdog`, fake clock via the `now_ms` parameter):

1. **Arm, full window:** after `tank_watchdog_init`, the supervisor is armed, not expired at the arming instant, and `time_to_expiry` equals the window.
2. **Init rejects bad args:** NULL supervisor and a zero timeout both return `-EINVAL`.
3. **Feed guards:** feed on an unarmed supervisor returns `-EAGAIN`; feed on NULL returns `-EINVAL`.
4. **Not expired before the window:** one ms before the deadline, `expired` is false and `time_to_expiry` is 1.
5. **Expired at and past the window:** at the deadline and well past it, `expired` is true and `time_to_expiry` is 0.
6. **Feed resets the window:** a feed near the old deadline moves the deadline out by one window.
7. **Sentinels:** `expired` is false and `time_to_expiry` is −1 for an unarmed supervisor and for NULL.

These cover every branch of all four functions (80%+ on `watchdog.c`).

**Integration (exercised by the existing suites, no new assertions):** `record_scan_service` and `app_tank_app` boot the scan service, which arms the supervisor and feeds it each scan, so the init and feed paths also run in those builds.

**Bench test** (board bring-up, out of scope for S-123, with the FRDM overlay): program the silicon watchdog to the same window, feed it from the scan loop, block the scan thread, and confirm the board resets into the safe-state idle sequence.

---

## Dependencies

- **S-122 (Clock-sync and health signals):** Merged (develop contains S-122). Health signals report boot ID and uptime, which are readable after a reset so the cloud sees a new boot.
- **Scan loop (S-058–S-065):** The scan service runs and records every 1 s; it is what feeds the supervisor. Already in place.
- **FRDM board overlay + EE pin mapping (not yet done):** needed for the silicon watchdog and the safe-state idle sequence — board bring-up, out of scope here.
- **Zephyr 4.5.0:** Pinned in ADR-0003; the supervisor itself uses no Zephyr APIs, so it also builds in the standalone test.

---

## Out of Scope

- **Silicon watchdog arming and the safe-state idle sequence:** the on-chip watchdog driver, the board overlay/devicetree node, and the reset behaviour (`SYS_REBOOT_WARM`, idle sequence) are FRDM board bring-up, deferred with the EE's pin mapping — the same way real SPI and GPIO reads are. This story delivers the supervisor the wiring will feed.
- **External watchdog:** No separate hardware watchdog or separate microcontroller.
- **Brown-out detector:** Over-voltage/under-voltage protection is EE hardware design; not part of firmware.
- **Over-temperature trip or emergency stop:** Hardwired safety chains (ADR-0001); NOT wired to this board in Phase 1. Channel 16 (the spare optocoupler input) is kept spare deliberately (decided 21 Nov 2026).
- **Watchdog reset telemetry:** The cloud infers a reset from a gap in records + a new boot ID (S-061 health signals). No separate "watchdog fired" signal.
- **Disabling the supervisor at runtime:** no disable API; a zero timeout in the scan config simply leaves it unarmed.

---

## Decisions Confirmed

1. **Feed window:** 30 s (`TANK_WATCHDOG_DEFAULT_TIMEOUT_MS`). Confirmed by tech lead.
2. **Feed point:** once per scan iteration, after the scan is taken (so the feed follows the critical data step, not every flash write). Confirmed by tech lead.
3. **Reset type (board layer):** `SYS_REBOOT_WARM` for the silicon watchdog wired at board bring-up. Confirmed by tech lead and EE.

---

## PR Checklist Notes

- [ ] Branch: `feature/S-123-watchdog` from `develop`
- [ ] PR title: `feat(firmware): S-123 watchdog and safe-state reset`
- [ ] PR body includes: goal, acceptance criteria met, test results, assumptions
- [ ] Linked issue: `Closes #251`
- [ ] Story label: `story`
- [ ] Safety label: `safety` (watchdog in `firmware/src/safety/`)
- [ ] Files changed: `firmware/src/safety/watchdog.{c,h}`, `firmware/tests/safety_watchdog/*`, `firmware/src/record/scan_service.{c,h}`, `firmware/src/app/tank_app.c`, `firmware/cmake/tank_app_sources.cmake`, `firmware/tests/record_scan_service/CMakeLists.txt`, `CHANGELOG.md`, `docs/stories/README.md`
- [ ] All 7 checklist items ticked honestly: branch name ✓, PR title scope ✓, Closes #N ✓, story label ✓, all checklist items ticked ✓, no secrets ✓, safety label (if applicable) ✓
- [ ] No new secrets, build files, or `.env` committed
- [ ] 80%+ line coverage on `firmware/src/safety/watchdog.c`
- [ ] CI passing: `firmware/ci.sh` output shows all tests pass, coverage gate passes
- [ ] One non-author collaborator approval (QA owner @prinz-assists)
- [ ] EE approval: CODEOWNERS check on `firmware/src/safety/`

---

## Assumptions

- **[Confirm]** Safe state on boot (no active outputs) is maintained across a reset by hardware design (outputs are GPIO idle/pull-down on FRDM reset) — to be verified at board bring-up with the EE.
- The silicon watchdog driver and overlay are intentionally out of scope here and will land with the FRDM board overlay (EE pin mapping), consistent with the deferral of real SPI and GPIO reads.
