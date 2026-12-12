# S-158: Give `firmware/app` log output for bench bring-up

**Story ID:** S-158
**GitHub issue:** #334 (open, labelled `story`, `firmware`)
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1. Observability only: no control, no actuation, no new signal, no new sensor. Nothing is written to the hardwired safety chain and no file under `firmware/src/safety/` is touched.
**Review flags:** one independent approval from a non-author collaborator. **No `safety` label** — `firmware/src/safety/` is not changed, so the EE's CODEOWNERS path is not involved.

---

## Goal

Make the FRDM say what it is doing on its console, so a bench operator can answer the question the S-156 run could not: **is the FRDM producing records, and is it sending them?**

---

## Background: why this is needed (verified 2026-12-12)

- `firmware/app/prj.conf` never enabled `CONFIG_LOG`, and there was no `LOG_*` or `printk` call anywhere in `firmware/app/` or `firmware/src/app/`. `firmware/src/app/tank_app.c`, which brings up the inputs, the flash log, the scan thread and the uplink thread, was entirely silent.
- Only `firmware/src/measurement/clock.c` and `health.c` hold log statements, and with `CONFIG_LOG` off they emit nothing either.
- So the S-156 bench finding "FRDM booted but the console went silent after boot" says **nothing** about whether the application ran: silence after the kernel banner is what this image produces in every state. S-157 recorded that correction.
- No `CONFIG_WDT_*` is set in this build, so a watchdog reset was already ruled out as the cause of the silence.
- The real open question from S-156 stands: the ESP32 read `records 0 published 0` for the whole session with its MQTT session up. Whether the FRDM produced nothing, produced and failed to send, or sent into a mis-wired LPUART2 cannot be told apart from the outside.

---

## Decisions already made (upstream)

- One consolidated record per second, acquired and logged whether or not a network is up (decided 26 Nov 2026; ADR-0004 decisions 3 and 12).
- The FRDM keeps the data and the buffer; the ESP32 is the comms helper over the framed UART link with delivery confirmation (ADR-0004 decisions 3, 4, 5; S-042/S-045).
- Up to five one-second records go out as one batch (ADR-0004 decision 6, S-063), and a prompt change sends at once (S-065).
- The device ID is the MCU factory UID (S-061, `firmware/src/app/device_id.c`); S-149 finding 4 records that it is **not** the ESP32's provisioned topic ID, and that the two are confused at the bench.
- No secret, credential, SSID or network address may appear in any log line (ADR-0005; S-157 removed such identifiers from the S-156 records).

## Decisions made in this story

1. **Zephyr's logging subsystem, deferred mode, default level INF (3).** Deferred keeps the console off the 1 s scan thread, so logging cannot shift the scan grid. INF is what a bench needs; `CONFIG_LOG_DEFAULT_LEVEL=2` in a board `.conf` quiets a site unit to warnings and errors with no code change, which is the turndown the issue asks for. Runtime filtering was not enabled: it costs flash and is useless without a shell, which this image does not have.
2. **Boot is reported step by step, by name.** `tank_app.c` gets a `boot_step()` helper that prints `boot step <name> ok` or `boot step <name> FAILED (<errno>)` for inputs, boot time, flash log, scan thread and uplink thread. A failure is therefore loud and names the part, which is exactly what S-156 lacked.
3. **Per-scan and per-batch detail is `LOG_DBG`; the answers are `LOG_INF`.** At INF the console carries the boot steps, the identity, a `DELIVERED` line per batch (one per 5 s at most, and that line *is* the diagnostic) and a progress summary every 30 s. There is no line per sample at 1 Hz. `CONFIG_LOG_DEFAULT_LEVEL=4` turns the per-scan and per-batch-handed lines on when a bench wants them.
4. **Repeated errors are reported once.** The scan service prints an error only when it differs from the previous one, so a stuck sensor cannot print the same line every second; the counters still rise and the 30 s summary still shows them.
5. **The progress summary runs on `main()`'s own thread.** `main()` used to return straight after `tank_app_start()`; it now sleeps and calls the new `tank_app_log_progress()` every 30 s. No new thread, no change to the data path, and the private service state stays private behind the existing `*_stats()` accessors.

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/app/prj.conf` | Enable `CONFIG_LOG`, `CONFIG_LOG_MODE_DEFERRED`, `CONFIG_LOG_DEFAULT_LEVEL=3`. |
| `firmware/app/src/main.c` | Register the `tank_main` log module; log the device ID (or its absence), the resolved log partition and the scan period; log a failed `tank_app_start()` loudly; then the 30 s progress loop. |
| `firmware/src/app/tank_app.c` | Register `tank_app`; `boot_step()` per stage; the input counts; the flash-log partition offset/size/sector; a warning when no ESP32 UART is configured; `tank_app_log_progress()`. |
| `firmware/src/app/tank_app.h` | Declare `tank_app_log_progress()`. |
| `firmware/src/communications/log_forwarder.c` | Register `tank_log_forwarder`; `LOG_DBG` for a batch handed to the link with its seq range, `LOG_INF` for `DELIVERED n of m, seq up to k`, `LOG_WRN` when a batch was not delivered. |
| `firmware/src/record/scan_service.c` | Register `tank_scan_service`; `note_error()` (report on change only) for build and append failures; `LOG_DBG` per logged scan. |
| `docs/stories/S-158-frdm-app-logging.md` | This spec (new). |
| `CHANGELOG.md` | New entry under `[Unreleased]`. |
| `PROJECT-STATUS.md` | Refresh per Definition of Done (S-143). |
| `docs/stories/README.md` | New S-158 row, after the S-157 row. |

No change under `firmware/src/safety/`, `interfaces/`, `shared/link-protocol/`, `.github/` or `scripts/`. No migration.

---

## Interfaces touched

None. The record schema, the signal list and the link protocol are unchanged.

---

## Acceptance criteria

1. `west build -p always -b frdm_mcxn947/mcxn947/cpu0 firmware/app` configures, compiles and links; the new flash and RAM figures are recorded in the PR. **Measured:** FLASH 65,616 B of 2 MB (3.13 %), RAM 45,624 B of 320 KB (13.92 %) — +11,540 B flash and +2,160 B RAM over S-156's 54,076 / 43,464, which is the logging subsystem and its deferred buffer.
2. `native_sim/native/64` still builds, and the existing ztest/Twister suites still pass with the 80 % line-coverage gate met (`firmware/ci.sh`).
3. At INF the console reports: each boot step with ok/FAILED and its errno; the device ID and the resolved log partition; a `DELIVERED` line naming the sequence number for each batch the link confirms; a progress summary every 30 s with scans logged, changed, skipped, build errors and append errors, and uplink polls, records delivered and errors.
4. No line contains a secret, credential, SSID or network address.
5. Behaviour is unchanged: the same stages run in the same order, the same values are returned, and no timing path gained a blocking console write (deferred mode).
6. `CHANGELOG.md`, `PROJECT-STATUS.md` and the `docs/stories/README.md` row are updated in the same PR.
7. **Bench (off-CI, the user's next step):** flashed to the FRDM, the console shows the boot steps and the progress lines, and the S-156 question is answerable from it. Not done in this story — the boards are on the user's bench.

---

## Test plan

- **Build:** both board targets above, `-p always`.
- **Unit:** the whole firmware component through `firmware/ci.sh` (clang-format, cppcheck, Twister, gcovr) — no suite changes expected, since no logic changed.
- **Size:** compare the linker's flash and RAM report against S-156's 54,076 B flash / 43,464 B RAM.
- **Bench (user):** flash and watch the console through the boot steps, then for a `DELIVERED` line once the link carries a batch.

---

## Out of scope

- Any behaviour change, new signal, control or actuation.
- A shell, log backends other than the console, or runtime log filtering.
- The real-hardware bench run itself (resumes S-149 criteria 3–7 / the S-156 retry).
- Logging inside `firmware/src/safety/` — that path needs EE approval and a `safety` label.
- The ESP32 side's logging, which already reports `records`/`published`/`confirmed`.

---

## Open questions

1. `[Confirm]` 30 s is the chosen progress interval and INF the chosen default level. If the bench wants them faster or quieter, `PROGRESS_INTERVAL_MS` in `main.c` and `CONFIG_LOG_DEFAULT_LEVEL` in `prj.conf` are the two knobs; no other change is needed.
2. `[Confirm]` The `LOG_WRN` for an undelivered batch comes at most every 5 s while the link is down. That is wanted at the bench; a site unit at level 2 still prints it, so if it proves noisy in the field it should move to the 30 s summary.

---

## PR checklist notes

- [ ] Title: `feat(firmware): give firmware/app log output for bench bring-up (S-158)`
- [ ] Branch: `feature/S-158-frdm-app-logging` from `develop`.
- [ ] `Closes #334`.
- [ ] No `safety` label (no safety path touched).
- [ ] One independent approval from a non-author collaborator.
- [ ] No secrets, hardware files or private test records committed.
- [ ] `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` updated.
- [ ] Both board builds pass; firmware suites and the coverage gate green.
- [ ] Merge `develop` into the branch (no rebase, no force-push) once PR #333 lands, before review.
