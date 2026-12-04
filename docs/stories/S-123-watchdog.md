# S-123: FRDM Watchdog and Safe-State Reset

**Story ID:** S-123  
**Title:** FRDM Watchdog and Safe-State Reset  
**GitHub Issue:** #251 (populated after issue creation)

---

## Goal

Implement a Zephyr RTOS watchdog on the FRDM-MCXN947 that resets the device if the main scan thread hangs, ensuring safe state on timeout. Per ADR-0003 safety layer rules, the watchdog is a status-read-only monitoring mechanism—it detects unsafe conditions and triggers a hardware reset, but does not control hardware directly in Phase 1. This is the final firmware safety piece before bench FAT (Factory Acceptance Test).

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

1. **Watchdog is status-read-only** — ADR-0003 §"Four layers": safety-status reads in `firmware/src/safety/` only. The watchdog detects thread hang and triggers Zephyr's internal hardware reset; it does not control external hardware.
2. **Safe state on reset** — Zephyr watchdog triggers `SYS_REBOOT_WARM` via `k_sys_reboot()`. Before reset fires, the main loop ensures it has just updated the scan record and confirmed all data is safe (all outputs stay at boot-time idle; no active control in Phase 1).
3. **Zephyr native watchdog** — Use Zephyr's built-in watchdog driver (`drivers/watchdog`) with native_sim stub. No external watchdog in Phase 1.
4. **Configurable timeout** — Timeout is a Kconfig variable `CONFIG_TANK_WATCHDOG_TIMEOUT_SEC` (default 30 s, units seconds). Must be > the longest scan cycle (currently 1 s) plus margin for occasional jitter.
5. **Main loop pets the dog** — `firmware/app/app.c` calls a watchdog "feed" function in every scan iteration after recording. If a feed is missed (thread blocked, hangs, stack overflow, exception), the watchdog timer expires and forces a reset.

---

## Files to Create or Change

**Create:**
- `firmware/src/safety/watchdog.c` — Watchdog init, feed, and ISR stub for native_sim
- `firmware/src/safety/watchdog.h` — Public API: `watchdog_init()`, `watchdog_feed()`
- `firmware/tests/test_watchdog.c` — Unit tests (fake clock, timeout scenario)

**Change:**
- `firmware/app/app.c` — Call `watchdog_feed()` in main loop after every scan record
- `firmware/app/prj.conf` — Enable Zephyr watchdog, set `CONFIG_TANK_WATCHDOG_TIMEOUT_SEC`
- `firmware/app/boards/native_sim.overlay` — Watchdog device reference for native_sim (stub)
- `firmware/cmake/tank_app_sources.cmake` — Add `src/safety/watchdog.c` to sources
- `CHANGELOG.md` — Record S-123 completion
- `docs/stories/README.md` — Update story status table

---

## Interfaces Touched

**None** — Watchdog is internal (not part of CBOR record schema or cloud interface). It is a safety mechanism only. Device liveness and health are reported via S-122 health signals (boot count, uptime, thread state) if needed; watchdog resets are not directly signalled (the cloud detects them as a gap in records + new boot ID).

---

## Acceptance Criteria

1. ✓ Watchdog module created at `firmware/src/safety/watchdog.c/.h` with public `watchdog_init()` and `watchdog_feed()` functions.
2. ✓ Watchdog initialized on boot (called from `firmware/app/app.c` before entering the main scan loop).
3. ✓ Main loop calls `watchdog_feed()` once per scan iteration (every 1 s), after the scan record is committed to the flash log.
4. ✓ Timeout triggers a Zephyr warm reset via `k_sys_reboot(SYS_REBOOT_WARM)` if any feed is missed.
5. ✓ Timeout is configurable via `CONFIG_TANK_WATCHDOG_TIMEOUT_SEC` Kconfig variable (default 30 s).
6. ✓ native_sim board overlay references the watchdog device (stub, no-op on simulation).
7. ✓ Unit tests with fake clock verify timeout trigger; test verifies reset path is called after timeout expires without feed.
8. ✓ 80% line coverage on `firmware/src/safety/watchdog.c`.
9. ✓ CMake wiring: `firmware/cmake/tank_app_sources.cmake` includes watchdog source.
10. ✓ CI passes: `firmware/ci.sh` runs ztest + Twister + gcovr; cppcheck and clang-format pass.

---

## Test Plan

**Unit tests** (`firmware/tests/test_watchdog.c`):

1. **Initialization test:** Call `watchdog_init()`, verify device is started, timeout is set to `CONFIG_TANK_WATCHDOG_TIMEOUT_SEC`, feed counter is zero.
2. **Feed increments counter:** Call `watchdog_feed()` multiple times, verify counter increments each time (proves feed is callable).
3. **Timeout triggers reset (fake clock):** 
   - Mock Zephyr's clock to allow time to advance without real delay.
   - Set timeout to 1 s (via test override or Kconfig for test).
   - Call `watchdog_init()`.
   - Do NOT call `watchdog_feed()`.
   - Advance clock by 1.5 s (fake, via `k_sleep()` with stubbed clock or `k_busy_wait()`).
   - Verify that the internal timeout ISR fired and `k_sys_reboot(SYS_REBOOT_WARM)` was called.
   - **Implementation note:** The reset is detected by checking that a mock or spy for `k_sys_reboot()` was called; Zephyr's native_sim allows this via Zephyr test hooks.
4. **Feed resets counter:** 
   - Set timeout to 1 s.
   - Call `watchdog_init()`.
   - Advance clock by 0.5 s (fake).
   - Call `watchdog_feed()`.
   - Advance clock by another 0.6 s (total 1.1 s from init, but only 0.6 s since feed).
   - Verify that reboot was NOT called (the feed reset the timer).
5. **Coverage:** Verify that all code paths (init, feed, ISR, kconfig dispatch) are exercised; aim for 80%+ on watchdog.c.

**Integration test** (simulator or bench, out of scope for this story):
- Run the full firmware stack on native_sim for 10+ scan cycles.
- Verify that `watchdog_feed()` is called once per cycle (manual log inspection or trace point).
- Inject a thread hang by blocking the scan loop in `app.c` and verify the watchdog resets the system.

**Bench test** (after board overlay and real GPIO are ready, out of scope for S-123):
- Load firmware on the FRDM real board (requires S-124 or EE pin mapping).
- Run the main loop and verify feed is called.
- Block the main thread and verify the board resets (observe via UART debug output or LED blink pattern).

---

## Dependencies

- **S-122 (Clock-sync and health signals):** Merged (develop contains S-122). Watchdog depends on clock being available for timeout calculations. Health signals report boot count and uptime, which are readable after a watchdog reset.
- **Main scan loop:** `firmware/app/app.c` must have a main loop that calls `watchdog_feed()` after each scan. Per S-058–S-065, the scan loop is already running and recording every 1 s.
- **Zephyr 4.5.0:** Already pinned in ADR-0003. Native_sim board support is built in.

---

## Out of Scope

- **External watchdog:** No separate hardware watchdog or separate microcontroller. The FRDM's on-chip watchdog is used.
- **Brown-out detector:** Over-voltage/under-voltage protection is EE hardware design; not part of firmware.
- **Over-temperature trip or emergency stop:** These are hardwired safety chains (ADR-0001 safety rules); they are NOT wired to this board in Phase 1 and are not part of this story. Channel 16 (the spare optocoupler input) is kept spare deliberately (decided 21 Nov 2026).
- **Watchdog reset telemetry:** The cloud will infer a reset by observing a gap in records + a new boot ID (S-022, S-061 health signals). No separate "watchdog fired" signal is sent.
- **Disabling watchdog:** Watchdog is always enabled once initialized. There is no "disable" API for Phase 1.
- **Watchdog interrupt handlers for user code:** Watchdog fires a Zephyr internal reset ISR only; user code cannot hook it.

---

## Open Questions [Confirm]

1. **Timeout value default (30 s):** Should this remain 30 s, or would a shorter or longer default be safer? (Answer: 30 s is a safe margin; override per site in Kconfig if needed. Confirm with tech lead.)
2. **Feed location in app.c:** Should `watchdog_feed()` be called after `flash_log_write()` (after data is safe) or before (earlier in the cycle)? (Answer: After data is committed to flash log; this ensures that if the write hangs, the watchdog will catch it. Confirm with tech lead.)
3. **Cold vs. warm reset:** Should watchdog use `SYS_REBOOT_WARM` or `SYS_REBOOT_COLD`? (Answer: `SYS_REBOOT_WARM` per ADR-0003; it clears RAM and allows re-entry to bootloader but not a full power cycle. Confirm with tech lead and EE.)

---

## PR Checklist Notes

- [ ] Branch: `feature/S-123-watchdog` from `develop`
- [ ] PR title: `feat(firmware): S-123 watchdog and safe-state reset`
- [ ] PR body includes: goal, acceptance criteria met, test results, assumptions
- [ ] Linked issue: `Closes #251`
- [ ] Story label: `story`
- [ ] Safety label: `safety` (watchdog in `firmware/src/safety/`)
- [ ] Files changed: `firmware/src/safety/watchdog.{c,h}`, `firmware/tests/test_watchdog.c`, `firmware/app/app.c`, `firmware/app/prj.conf`, `firmware/app/boards/native_sim.overlay`, `firmware/cmake/tank_app_sources.cmake`, `CHANGELOG.md`, `docs/stories/README.md`
- [ ] All 7 checklist items ticked honestly: branch name ✓, PR title scope ✓, Closes #N ✓, story label ✓, all checklist items ticked ✓, no secrets ✓, safety label (if applicable) ✓
- [ ] No new secrets, build files, or `.env` committed
- [ ] 80%+ line coverage on `firmware/src/safety/watchdog.c`
- [ ] CI passing: `firmware/ci.sh` output shows all tests pass, coverage gate passes
- [ ] One non-author collaborator approval (QA owner @prinz-assists)
- [ ] EE approval: CODEOWNERS check on `firmware/src/safety/`

---

## Assumptions

- **[Confirm]** Zephyr 4.5.0 watchdog driver is available on native_sim board and can be mocked for unit tests.
- **[Confirm]** Main scan loop in `firmware/app/app.c` is accessible for `watchdog_feed()` calls without major refactoring.
- **[Confirm]** Safe state on boot (no active outputs) is maintained across a watchdog-triggered reset by hardware design (outputs are GPIO idle/pull-down on FRDM reset).
