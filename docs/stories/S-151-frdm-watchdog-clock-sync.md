# S-151: Prove FRDM clock-sync, health signals and watchdog on real hardware

- Story ID: S-151 (issue #317). Type: story. Priority: Must (first real-silicon proof of the FRDM timing/health/watchdog layer). Points: 3 (bench bring-up, no new repo logic expected; the silicon-watchdog work, if authorised, is its own safety-labelled story).
- Component: firmware (FRDM `firmware/app`, Zephyr on `native_sim` today; real board at the bench). Review flags: one collaborator other than the author (`prinz-assists`, QA owner). **This spec PR touches only `docs/` and the status files — no safety path, so no `safety` label and no EE gate on it.** The *implementation* it describes (the silicon watchdog and safe-state reset) lives in `firmware/src/safety/` and the board overlay, so it will need **EE (`@gamitriyan-del`) approval via CODEOWNERS and the `safety` label** on its own PR.

## Goal
Prove on the real FRDM-MCXN947 — connected at the bench on COM4, already flashed with `firmware/app` producing and forwarding batches (confirmed 2026-12-10) — the timing, health and watchdog logic built in S-122 and S-123, which is `native_sim`-only today:
- (a) **clock sync:** SNTP plus boot-relative time with a boot ID and a "time not yet known" flag (ADR-0004 decision 11);
- (b) **health signals:** heartbeat/uptime and the health-LED status reporting real board state;
- (c) **watchdog:** the supervisor's expiry actually resets the MCU on a stalled scan thread and the board comes back to a safe state.

This is the FRDM counterpart to the ESP32 real-hardware thread (S-147 board/network bring-up; S-148 the in-repo `esp32/app`; S-149/S-150 the end-to-end bench and NVS provisioning). It is device bring-up: **no new repo features**, and no code change in this spec PR. Any firmware that bench work turns out to need is raised as its own PR and its own story under the 80 % gate — and the silicon-watchdog piece, being a safety path, only after the tech lead and the EE agree (see **Blocking issues**).

## Phase check
Phase 1: sense, transmit, see. Clock, health and the watchdog supervisor are read-only monitoring and diagnostics (ADR-0003 four-layer model; ADR-0004 decision 11). The watchdog **recovers the controller itself** — it resets the MCU and returns to the Phase-1 safe state (no active outputs). It must **never drive any output into the hardwired safety chain**, which this board only ever reads (AGENTS.md section 1; the FRDM overlay is input-only, S-131). Confirming that boundary holds on real silicon is part of this story's acceptance. No control, no actuation, no new sensors. Phase check passes **provided the safe-state reset is recovery-only**; if the proof were to need any write to a safety-chain signal, it stops here and goes to the tech lead and EE first.

## Component(s)
- FRDM `firmware/app` (S-060/S-061) with the real board overlay `firmware/app/boards/frdm_mcxn947.overlay` (S-131), flashed to the FRDM-MCXN947 (COM4), producing and forwarding batches.
- `firmware/src/measurement/clock.c` (boot-relative time, boot ID, time-known flag — S-122).
- `firmware/src/communications/sntp_client.c`, `clock_sync.c`, `boot_time` (SNTP and the sync/health status — S-038/S-122). **Not built into the app today** (see Blocking issues).
- `firmware/src/safety/watchdog.c` (supervisor bookkeeping — S-123) and the scan service that feeds it (`firmware/src/record/scan_service.c`).
- Board bench tooling: the FRDM MCU-Link debug probe for flash and the console VCOM (COM4); builds via Zephyr under WSL2 (`~/tank-ci.sh` for local CI — the C: path's space breaks Zephyr, so the script works around it, same as the firmware CI). ESP-IDF and esptool are **not** used here (those are the ESP32 thread).

## Decisions already made
- **ADR-0004 decision 11:** boot-relative time with a boot ID and a "time not yet known" flag; SNTP syncs the clock when a time source is reachable; the device keeps running on boot-relative time if SNTP fails (no hard stop).
- **ADR-0003:** four firmware layers plus `safety/` for status reads; safety code (the watchdog and its reset) lives in `firmware/src/safety/` and the board overlay.
- **S-122:** boot ID, time-known flag, heartbeat and health-LED status are diagnostics only; `clock.c` is `native_sim`-proven; `prj.conf` enables `CONFIG_NVS` but **not** the network stack or SNTP.
- **S-123 decisions (confirmed by the tech lead and EE):** supervisor is status-only bookkeeping, holds no hardware handle and drives nothing; feed window is the named constant `TANK_WATCHDOG_DEFAULT_TIMEOUT_MS` = 30 s; the scan loop feeds it once per scan after the scan is taken (`scan_service.c`); the **silicon watchdog that actually resets the MCU uses `SYS_REBOOT_WARM`** and is wired in the board layer with the EE's pin mapping and overlay — explicitly **deferred to board bring-up** in S-123, the same way the real SPI/GPIO reads were before S-131.
- **S-131:** the FRDM overlay is input-only and was bench-proven to have **no write path to the hardwired safety chain**; it contains no `wdog` node (the silicon watchdog was never added).
- **The board is already flashed and running `firmware/app`** on real silicon (confirmed 2026-12-10), so this story does not cover FRDM first-boot bring-up; it exercises the timing/health/watchdog behaviour of the running image and the one piece still to be written (the silicon watchdog).

## Files to create or change
- `docs/stories/S-151-frdm-watchdog-clock-sync.md`: this spec.
- `PROJECT-STATUS.md` and the `docs/stories/README.md` row: updated as part of Definition of Done (AGENTS.md section 8).
- Bench evidence (serial logs, reset traces, board-revision notes): kept **outside the public repo** where it carries hardware review records (AGENTS.md section 3). Only the non-sensitive bring-up summary is appended to this spec, as S-147's "Bench result" section was.
- No firmware change in this PR. The silicon-watchdog implementation (overlay `wdog` node, driver arming, `SYS_REBOOT_WARM` on expiry, safe-state idle) is a **separate safety-labelled story and PR**, gated on the tech lead and EE (Blocking issues §1). The SNTP-on-board wiring is likewise its own story (Blocking issues §2).

## Interfaces touched
- None. Clock, health and the watchdog are internal. The cloud infers a reset from a gap in records plus a new boot ID (S-061 health signals), so no "watchdog fired" signal is added. `interfaces/` is not changed. cbor2 stays at 5.9.0 for all of Phase 1 (S-142).

## Acceptance criteria
1. **Boot-relative clock on real silicon.** On the running `firmware/app`, `clock.c` provides a monotonic boot-relative time; a boot ID that is stable within a boot and fresh on the next boot; and the "time not yet known" flag. Recorded: the boot ID and time-known flag observed on the console/records across two boots.
2. **Heartbeat/uptime on real silicon.** The ~1 Hz heartbeat/uptime advances with real board uptime and is observable (console or the forwarded records). Recorded: two readings far enough apart to show advance.
3. **Supervisor fed on real silicon.** The scan service arms the supervisor (30 s window) and feeds it each scan; under normal running the window never expires. Recorded from the running image.
4. **Watchdog reset proof (the core of goal c).** With the silicon watchdog wired (Blocking issues §1, EE-approved), a deliberately stalled scan thread causes the MCU to reset within the feed window and the board returns to the Phase-1 **safe state** (no active outputs; inputs read again; a fresh boot ID; records resume after the gap). Recorded: the stall method, the time to reset, and the post-reset safe-state evidence.
5. **No safety-chain write.** The reset path is confirmed recovery-only: it resets/recovers the controller and **drives nothing into the hardwired safety chain**. Confirmed with the EE against the overlay and the reset code; consistent with S-131's no-write-path result.
6. **SNTP (goal a), honestly scoped.** If a time source is made reachable to the FRDM (Blocking issues §2), SNTP sets the clock and clears the time-not-known flag; otherwise this criterion is recorded as **not proven** with the reason, and only the boot-relative path (criterion 1) is claimed. No criterion is silently skipped.
7. **Health-LED status (goal b).** If a health-LED input is wired to the overlay, its status read is verified against the signal; otherwise recorded as **not wired** (DI16 is spare, S-131) and only heartbeat/uptime is claimed.
8. **Evidence and honesty.** Every criterion is marked proven / not proven / blocked with its reason. Nothing is claimed that the bench did not show. Hardware review records stay private (AGENTS.md section 3).

## Test plan
- **Host regression (must stay green, run if any fix lands):** `firmware/ci.sh` via WSL2 (`~/tank-ci.sh`) — ztest + Twister on `native_sim` + gcovr, cppcheck and clang-format. The S-122/S-123 suites (`safety.watchdog`, clock, health, scan-service) are unchanged.
- **Bench, real hardware (after spec approval, and after the silicon-watchdog story for criterion 4):**
  - Capture the FRDM console (COM4) across a reset to read the boot ID, time-known flag and heartbeat/uptime (criteria 1–3).
  - With the silicon watchdog wired and EE-approved: program it to the 30 s window, block the scan thread, and confirm the MCU resets into the safe-state idle sequence (criteria 4–5). Observe outputs stay idle through the reset.
  - If a time source is reachable, confirm SNTP sets the clock (criterion 6); otherwise record it as not proven.
- **Evidence:** serial logs and reset traces stored **outside** the repo where they carry hardware identifiers; the non-sensitive summary appended to this spec.
- Coverage gate is not changed by this story; no new repo logic is expected here. Any fix that adds logic is covered in its own PR under the 80 % gate.

## Blocking issues

### 1. Silicon watchdog and safe-state reset are unwritten safety code (STOP-and-ask, EE-gated)
Goal (c) — proving the watchdog **resets the MCU and returns to a safe state** — cannot be run today, because the thing that would do the reset does not exist yet:
- `firmware/src/safety/watchdog.c` is pure supervisor bookkeeping (`tank_watchdog_init/feed/expired/time_to_expiry`, clock passed in). It holds no hardware handle and resets nothing.
- `firmware/src/record/scan_service.c` feeds the supervisor each scan (`tank_watchdog_feed`, line ~93) but **nothing acts on `tank_watchdog_expired()`** — there is no code path that reboots.
- `firmware/app/boards/frdm_mcxn947.overlay` (S-131) has **no `wdog` devicetree node**, no `CONFIG_WATCHDOG`, no `SYS_REBOOT_WARM`, and no safe-state idle sequence.

Proving goal (c) therefore requires **new code in a safety path**: a `wdog` node in the overlay, the watchdog driver arming, the reset action on expiry (`SYS_REBOOT_WARM`, per S-123), and the safe-state idle sequence after reset. Per AGENTS.md section 1 ("If a request touches trips, interlocks, safe states, watchdog … stop and ask before building") and the CODEOWNERS rule for `firmware/src/safety/`, this is **not** written in this story. It is raised to the **tech lead** for a go-ahead and to the **EE (`@gamitriyan-del`)** for design review and CODEOWNERS approval, as its own `safety`-labelled story and PR. The safe-state reset must be **recovery-only** (reset the controller; drive nothing into the hardwired safety chain), consistent with S-131's no-write-path result and the S-123 `[Confirm]` that outputs stay idle across a reset by hardware design.

### 2. SNTP has no network path on the FRDM today
Goal (a)'s SNTP half cannot be proven on the board as `firmware/app` is built:
- `firmware/src/communications/sntp_client.c` uses `zephyr/net/sntp.h` and is marked "not built or exercised by any test"; `firmware/app/prj.conf` enables `CONFIG_NVS` only — **no `CONFIG_NET`, no `CONFIG_SNTP`**.
- `tank_app_start` (`firmware/src/app/tank_app.c`) never starts a clock-sync poller: it wires boot-time, the flash log, the scan service and the UART forwarder, nothing that calls `tank_clock_sync_poll`.
- The FRDM has no IP interface in Phase 1 — the ESP32 is a UART comms helper (ADR-0004 decision 3), not a NIC for the FRDM. So there is no route for `sntp_simple()` to reach a server from the FRDM.

What **is** provable on the board today for goal (a) is the **boot-relative** path: boot-relative time, a boot ID fresh each boot, and the time-not-known flag staying set because no sync happens (criterion 1). Making real SNTP work on the FRDM needs a decided network path (e.g. time relayed over the ESP32 link, or an Ethernet/Wi-Fi NIC on the FRDM) — an architecture question for the tech lead, its own story, not this bring-up.

### 3. Health-LED input is not on the overlay
Goal (b): the heartbeat/uptime path is observable, but the health-LED GPIO read has **no node** in `frdm_mcxn947.overlay` (DI16 is the spare channel, kept spare by the 21 Nov 2026 decision and S-131). So only heartbeat/uptime is provable now; the LED read is recorded as not wired.

## Bench result
_To be appended after the bench run, in the S-147 style. Not yet run: criterion 4 is gated on the silicon-watchdog story (Blocking issues §1), and criteria 1–3 await a controlled reset on the tech lead's live bench. Hardware review records stay private; only the non-sensitive summary goes here._

## Out of scope
- Writing the silicon watchdog, its overlay node, the `SYS_REBOOT_WARM` reset path or the safe-state idle sequence (Blocking issues §1): a separate safety-labelled, EE-approved story.
- Enabling the network stack/SNTP on the FRDM or deciding its network path (Blocking issues §2): a separate story and an architecture decision.
- The ESP32 thread (S-147/S-148/S-149/S-150), the FRDM-to-ESP32 end-to-end uplink, and anything over the UART link.
- Any cloud account or AWS service (ADR-0007's three gates); 4G; Phase 2 features (control, actuation, new sensors, analytics).
- Hardware schematics and hardware review records — never in this public repo (AGENTS.md section 3).

## Open questions `[Confirm]`
1. ~~**[Confirm] Silicon-watchdog go-ahead.**~~ **Resolved — authorised by the tech lead on 2026-12-10.** A separate `safety`-labelled story (EE design review + CODEOWNERS approval) will add the `wdog` overlay node, the arming, the `SYS_REBOOT_WARM` reset on expiry and the safe-state idle sequence, then prove goal (c) on the bench. Until that lands, S-151 stays a partial proof (criteria 1–3 only). The reset must stay recovery-only (drives nothing into the hardwired safety chain).
2. **[Confirm] Controlled reset on the live bench.** May the running FRDM be reset (debug probe) to capture the boot banner — boot ID and time-known flag — for criteria 1–2? This interrupts the live forwarding briefly.
3. **[Confirm] SNTP network path.** Is a FRDM time source in scope for Phase 1 at all (time relayed over the ESP32 link, or an FRDM NIC), or does Phase 1 run on boot-relative time only, with SNTP deferred? This decides whether criterion 6 is ever in play.

## PR checklist notes
- Branch `feature/S-151-frdm-watchdog-clock-sync` from `develop`. Title `docs(docs): record the FRDM watchdog/clock-sync real-hardware spec and blockers (S-151)` (docs-only: spec + status files). `Closes #317`.
- All 7 checklist items ticked honestly; "Tests added or updated" is **not** ticked (none added). The Safety checklist item is ticked on the "does not touch a safety function" clause: this PR only *documents* the watchdog, it changes no safety code — so **no `safety` label** on this PR. The future implementation PR carries the `safety` label and the EE's approval.
- Co-author `prinz-assists` only.
