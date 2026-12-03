# S-122: FRDM Clock Synchronization and Health Signals

## Story ID and Title
**S-122: FRDM Clock Synchronization (SNTP) and Health Signals**

## Goal
Implement SNTP-based real-time clock (RTC) synchronization on the FRDM controller to track boot-relative time with a boot ID and time-not-yet-known flag. Add health monitoring with a read-only health LED status and heartbeat counter for diagnostics and stale-data detection.

## Phase Check
Phase 1. Time synchronization and health signals are core monitoring infrastructure; ADR-0004 decision 11 mandates SNTP + boot ID + time flag; health signals enable the backend to flag stale readings and support watchdog logic.

## Components
- Firmware: `firmware/src/measurement/clock.c` (SNTP sync, boot-relative time, boot ID, time flag)
- Firmware: `firmware/src/measurement/health.c` (health LED status, heartbeat counter)
- Tests: `firmware/tests/` with native_sim, fake SNTP, LED stub
- CMake: wired into `firmware/cmake/` signal table

## Review Flags
- One non-author collaborator approval required (standard)
- Safety paths: none (time and health are diagnostic, not control)

## Decisions Already Made
- **ADR-0004 decision 11:** Boot-relative time with boot ID and "time not yet known" flag; SNTP used to sync RTC at boot; fallback to boot time if SNTP fails but device operates (no hard stop).
- **ADR-0003:** Four-layer firmware (hardware, measurement, record, communications); `measurement/` holds sensor and time data.
- **S-002:** Measurement layer established; clock module integrates as part of the measurement subsystem.
- **S-012 / interfaces/signals.yaml:** Boot ID and time-known flag included in the record schema; clock module must expose them for packing into records.
- **P1-05 / S-022:** Digital inputs include health LED status (normally-open, 5 s debounce); treated as equipment status (not safety-chain). Read via the existing optocoupler layer.

## Files to Create or Change
- **Create:** `firmware/src/measurement/clock.h` (time-query API, boot ID, time-known flag)
- **Create:** `firmware/src/measurement/clock.c` (SNTP sync, RTC management, boot-relative time calculation)
- **Create:** `firmware/src/measurement/health.h` (health LED status query, heartbeat counter API)
- **Create:** `firmware/src/measurement/health.c` (read health LED, increment heartbeat, detect stale health)
- **Create:** `firmware/tests/test_clock.c` (SNTP sync, time queries, boot ID persistence, time-not-known flag)
- **Create:** `firmware/tests/test_health.c` (LED status read, heartbeat increment, stale detection)
- **Change:** `firmware/cmake/signals.cmake` (add clock and health signals to the generated list)
- **Change:** `firmware/app/prj.conf` (enable SNTP, enable RTC driver, set time-sync timeout, real GPIO on board build; stub on native_sim)
- **Change:** `firmware/app/boards/native_sim.overlay` (GPIO stub for health LED, fake SNTP server address)

## Interfaces Touched
- **Input:** SNTP (NTP time from server via network stack); health LED GPIO / optocoupler digital input (read-only).
- **Output:** Boot ID, time, time-known flag stored in flash (startup) and provided via time-query API; heartbeat counter updated each second; health LED status reported with each record.
- **Inter-module:** Clock module called by record packer (S-058, S-062) to get boot ID and time flag; health LED status read by digital-input layer (P1-05) and packed into records.

## Acceptance Criteria
1. **SNTP Sync:** RTC synchronized within 10 seconds of boot (measured on native_sim with mocked time delta); if SNTP fails, device continues with boot-relative time and time-not-known flag set to `true`.
2. **Time Query API:** `clock_now()` returns boot-relative time in milliseconds, boot ID (uint32), and time-known flag (bool) in a struct; queries work after boot, during sync, and after sync succeeds.
3. **Boot ID:** Unique 32-bit ID generated at first boot, persisted in flash (erased only on full factory reset, not on reboot); same boot ID across all records until next factory reset.
4. **Time-Not-Known Flag:** Set to `true` until first successful SNTP response or timeout; set to `false` after sync succeeds; persisted and restored from flash on reboot so the flag survives power loss.
5. **Health LED Status:** Read from GPIO/optocoupler digital input (channel 16 reserved, configured as normally-open, 5 s debounce); reported as part of each one-second record; debounce counts apply.
6. **Heartbeat Counter:** Incremented once per record scan (~1 Hz); rolls over at max uint32; serves as a simple liveness indicator for backend stale-data logic; queried via API for diagnostics.
7. **Unit Tests:** 80%+ line coverage; tests include SNTP success/fail, boot ID persistence, time-known flag transitions, time queries before/after sync, health LED status reads, heartbeat increment, and stale detection (native_sim with stubbed time and GPIO).
8. **CMake Integration:** Clock and health signals added to `firmware/cmake/signals.cmake`; `firmware/ci.sh` builds, lints, tests, and reports coverage at or above 80%.
9. **CI Passing:** All checks pass: `firmware` job on GitHub CI, cppcheck with approved severities, clang-format, ztest on native_sim, gcovr coverage gate.

## Test Plan
### Simulator (native_sim, no real hardware)
- **SNTP Sync Test:** Boot module, mock `time_set_epoch()` with a large delta (e.g., 100 seconds), verify that `clock_now()` reflects synced time and time-known flag becomes `true`.
- **SNTP Failure Test:** Boot module, mock `time_set_epoch()` as failing, verify device continues at boot-relative time with time-known flag `false`.
- **Boot ID Persistence Test:** Generate boot ID, store and retrieve from NVS (non-volatile storage), verify same ID across reboots.
- **Time Query Test:** Call `clock_now()` before sync, during sync, and after sync; verify boot-relative time is monotonic and boot ID matches.
- **Health LED Test:** Mock GPIO read to return 0 (open) and 1 (closed); verify health_led_status() returns the same; verify debounce (5 s) is respected.
- **Heartbeat Test:** Call `health_tick()` in a loop, verify counter increments and wraps at max uint32.
- **Coverage:** Native_sim run with gcovr; target 80%+.

### Bench Test (optional, real hardware after board overlay)
- Connect health LED GPIO to a logic analyzer; verify LED status reads match the signal.
- Confirm SNTP sync via system time update on the board.

## Out of Scope
- **NTP server configuration:** NTP server address is set in prj.conf and board overlay; server selection and failover are Phase 2.
- **GPS fallback:** Fallback time sources (GPS, radio time, cellular time) are Phase 2.
- **Thermal runaway detection:** Health module reports LED status and heartbeat only; thermal runaway trips are Phase 2.
- **Clock adjustment on running device:** Time jumps after sync (e.g., backward jumps) are tolerated in Phase 1; smoothing is Phase 2.
- **Leap second handling:** Not applied in Phase 1.
- **Daylight saving time:** Not applied in Phase 1.

## Open Questions `[Confirm]`
1. **SNTP Timeout:** Confirm 10 seconds is acceptable for time-sync timeout. If device is behind a firewall blocking port 123, should it fall back to 4G modem time (Phase 2) or proceed with time-not-known flag?
2. **Health LED Normally-Open:** Confirm channel 16 is reserved for health LED as normally-open with 5 s debounce (not part of P1-05 digital input set). Will the EE provide the GPIO pin mapping for the real board?
3. **Boot ID Storage:** Confirm NVS (non-volatile storage) is available on the FRDM board via Zephyr APIs; fallback to a stub if not available in Phase 1?
4. **Heartbeat Use:** Heartbeat counter increments at ~1 Hz; backend will use it to detect stale readings (no new records for X minutes). Confirm 1 Hz is granular enough or if finer resolution is needed.

## PR Checklist
- [ ] Spec reviewed and approved
- [ ] Branch: `feature/S-122-clock-sync-health`
- [ ] Issue: S-122 (GitHub) with `story` label
- [ ] Commit messages: `type(scope): description` with S-122 reference
- [ ] Code review: one non-author collaborator approval
- [ ] Tests: 80%+ coverage, all passing on native_sim and CI
- [ ] PR description includes: goal, files changed, test results, any assumptions `[Confirm]`
- [ ] All GitHub checks passing: `ci-gate`, `pr-policy`, `interfaces-review` (if interfaces touched)
- [ ] CHANGELOG.md updated with new feature entry

## Notes
- Clock module depends on Zephyr SNTP and RTC drivers; `prj.conf` must enable them.
- Boot ID and time-known flag are persisted in flash to survive resets; NVS (non-volatile storage) APIs used.
- Health LED reading occurs at the measurement layer; optocoupler debounce (5 s) is handled by the digital input driver and respected here.
- Record packer (S-058) must call `clock_now()` and `health_status()` to include boot ID, time-known flag, and health LED in each record.
- Heartbeat counter rolls over at max uint32 (~1.3 years at 1 Hz); backend should handle wraparound.
