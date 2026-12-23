# S-159: Bring up Ethernet on the FRDM and set the clock over SNTP

**Story ID:** S-159
**GitHub issue:** #341 (labelled `story`, `firmware`)
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1. Connectivity only: no control, no actuation, no new signal or sensor. Outbound connections only. Nothing under `firmware/src/safety/` is touched.
**Review flags:** one independent approval from a non-author collaborator. No `safety` label.

---

## Goal

The FRDM joins a network through its own Ethernet port, gets an address, and sets its clock over SNTP, without the ESP32.

This is the first of two stories. Publishing records over MQTT and TLS is the second and is not part of this one.

---

## Background

- ADR-0004 decisions 2 and 3: Ethernet is a primary uplink, and with Ethernet the FRDM sends directly. No ADR change is needed.
- The FRDM-to-ESP32 UART link does not carry data on the bench and the cause is not found (both UARTs pass internal loopback; the wire has not been measured with an oscilloscope). The tech lead decided on 22 Dec 2026 to use Ethernet only for now. The ESP32 path, with Wi-Fi and 4G, is deferred, not removed.
- With Ethernet only there is **no backup uplink**. During a network outage the records stay in the flash log.
- `firmware/app/prj.conf` enables no networking.
- `firmware/src/communications/sntp_client.c` and `clock_sync.c` exist from S-122. `sntp_client.c` has never been built or run, and the application does not use either file.
- The Zephyr board files already describe the Ethernet controller and PHY (RMII). Its pins (P1_4 to P1_7, P1_13 to P1_15, P1_20, P1_21) do not clash with the input pins in the board overlay. This is read from the devicetree and has not been tested on the board.

---

## Decisions made in this story

1. Zephyr's own network stack: IPv4, DHCP, DNS and SNTP. No static address.
2. Networking starts after the inputs, flash log and scan thread, on its own thread. A missing cable, DHCP server or time server never delays or stops scanning and logging.
3. The SNTP server name and the retry interval are Kconfig options, not values in the code.
4. The console reports link up or down, whether an address was obtained and whether the clock was set. No address, host name of a site or other network identifier is committed to the repository.
5. No listening service: no shell, ping responder setting beyond the stack's default, HTTP or telnet is enabled.

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/src/communications/net_service.c`, `.h` | New: network thread, link and address events, clock sync polling. |
| `firmware/src/app/tank_app.c` | Start the network service as the last boot step. |
| `firmware/cmake/tank_app_sources.cmake` | Add the new source, `sntp_client.c` and `clock_sync.c`, only when networking is enabled. |
| `firmware/app/Kconfig` | The SNTP server and retry interval options (create or extend). |
| `firmware/app/boards/frdm_mcxn947_mcxn947_cpu0.conf` | Networking options for the real board only. |
| `firmware/tests/` | ztest suite for the network service logic with a faked network. |
| `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` | Updated in the same PR. |

---

## Interfaces touched

None. No change to `interfaces/` or `shared/link-protocol/`.

---

## Acceptance criteria

1. The FRDM and `native_sim/native/64` builds pass; `firmware/ci.sh` passes with the 80 % coverage gate.
2. The FRDM flash and RAM figures are recorded in the PR and compared with S-158.
3. Bench: with a cable to a DHCP network, the console shows link up, address obtained and clock set.
4. Bench: with no cable, scanning and logging continue exactly as before, and the console reports the link as down.
5. Bench: plugging the cable in after boot gives an address and a set clock without a reset.
6. Bench: all 16 digital inputs and the fitted PT100 still read correctly with Ethernet enabled.
7. Records made before the clock is set stay marked "time not yet known" (ADR-0004 decision 11).

---

## Test plan

- **Unit:** network service states (no link, no address, sync failed, synced, link lost) with faked events and a fake SNTP function.
- **Build:** both targets with `-p always`.
- **Bench:** criteria 3 to 6 on the real board. No bench network identifiers go into the repository (S-157).

---

## Out of scope

- MQTT, TLS, certificates and the device key (next story, ADR-0005).
- Sending any record over Ethernet; the existing UART forwarder is left as it is.
- ESP32, Wi-Fi, 4G and failover (ADR-0004 decision 8).
- Any cloud account or AWS resource.

---

## Bench results (22 Dec 2026)

Real board, FRDM-MCXN947, USB power only, 24 V rig off. Build: FLASH 130,492 B of 2 MB (6.22%), RAM 78,136 B of 320 KB (23.85%) — up from S-158's 65,616 B / 45,624 B.

| Criterion | Result |
|---|---|
| 1. CI, 80% gate | **Met.** 243/243 test cases pass, lines 96.2% |
| 2. Flash/RAM recorded | **Met.** See above |
| 3. Boot with cable connected: link up, address, clock set | **Met.** Link up 2.3 s, DHCP address 12.3 s, clock set 72.7 s |
| 4. Boot with no cable: scanning continues, link reported down | **Met.** 30 scans logged by 30 s, 0 build/append errors, link stays reported down, no hang |
| 5. Cable plugged in after boot: address and clock without a reset | **Not met — known defect, see below** |
| 6. Digital inputs and PT100 still read correctly | **Partly checked.** 1 of 6 PT100 channels is physically fitted on the bench (the other five chip selects have no module); 150+ scans logged with 0 build errors throughout all of criteria 3–5's runs. At INF log level the console does not print sensor values, so this confirms "reads without error," not "reads the correct temperature" |
| 7. Pre-clock records flagged "time not yet known" | Not independently re-checked this bench session; behaviour is unchanged from S-122/S-123, which proved it on `native_sim` |

### Known defect: live Ethernet reconnection is not detected (criterion 5)

Reproduced three times. With the FRDM already booted and running (cable unplugged at boot, or cable unplugged after a successful connection), plugging the cable back in never produces `ethernet link up`, `network address obtained` or `clock set` — confirmed up to 150 s after reconnecting, with the link LEDs lit on **both** the FRDM's own RJ45 jack and the switch end, so the physical link is genuinely up. Scanning and logging are unaffected throughout (0 build/append errors). The only way to recover networking today is a reset or power cycle after the cable is connected, which criterion 3 and 4 show works correctly.

**Root cause, found by reading the vendored Zephyr source** (`zephyr/drivers/ethernet/phy/phy_mii.c`, `update_link_state()` / `check_autonegotiation_completion()` / `monitor_work_handler()`):

1. On detecting the link bit go high, `update_link_state()` sets `data->state.is_up = true` immediately and defers to `check_autonegotiation_completion()` to confirm autonegotiation finished.
2. `monitor_work_handler()` only invokes the link callback — which is what calls `net_eth_carrier_set()` and tells the network stack the link is up — when that function returns `rc == 0`.
3. Autonegotiation has a 4 second timeout (`CONFIG_PHY_AUTONEG_TIMEOUT_MS=4000`). If the switch takes longer than that to complete renegotiation after a cable is reconnected — plausible, since autonegotiation restarts from scratch — the function returns `-ETIMEDOUT` instead.
4. On that timeout, `monitor_work_handler()` does nothing: the callback is never invoked, and the timeout itself is logged at `LOG_DBG`, invisible at our default INF level.
5. `data->state.is_up` was already set `true` in step 1 and is never reset on the timeout path. Every later poll now short-circuits on `if (data->state.is_up) return -EAGAIN;` — the driver believes the link is already up and never tries again, silently, for as long as the application runs.

This is upstream Zephyr driver behaviour (`zephyr/drivers/ethernet/phy/phy_mii.c`), not code this story wrote, and not something to patch inside `firmware/`. A real fix means `update_link_state()` resetting `is_up = false` on an autonegotiation timeout so the next poll retries — a Zephyr issue/PR, out of scope here. Mitigation not attempted this session: raising `CONFIG_PHY_AUTONEG_TIMEOUT_MS` might reduce how often this is hit, but does not fix the underlying silent-timeout bug.

**Fixed in S-168 (23 Dec 2026)** by carrying Zephyr's own fix as a patch. At the time of this story:

**Accepted as a known limitation for this story.** Operational workaround: reset or power-cycle the FRDM after connecting Ethernet, rather than relying on a live reconnect.

---

## Open questions

1. `[Confirm]` The board file uses a random MAC address, so it changes at every boot. A client network may need a fixed one. Should it be derived from the MCU's unique ID in this story? **Answered in S-168: yes, it is now fixed and made from the chip's ID.**
2. `[Confirm]` Which SNTP server the bench and the site may use. A site firewall may block public servers.
3. `[Confirm]` Does the pilot site provide Ethernet at the panel?

---

## PR checklist notes

- Title: `feat(firmware): bring up FRDM Ethernet and SNTP (S-159)`
- Branch: `feature/S-159-frdm-ethernet-bringup` from `develop`.
- `Closes #341`.
- No secrets, network identifiers, hardware files or private test records.
