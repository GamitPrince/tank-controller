# S-168: Make the FRDM's Ethernet recover by itself

**Story ID:** S-168
**GitHub issue:** #358 (labels `story`, `firmware`)
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1. Reliability of the outbound connection only: no control, no actuation, no new signal. Nothing under `firmware/src/safety/` is touched.
**Review flags:** one approval from a non-author collaborator. No `safety` label. If the cause turns out to be power or wiring, the EE decides the remedy.

---

## Goal

After a cable is reconnected or the link drops, the FRDM is back on the network without a reset. The other Ethernet faults seen on the bench are explained, or measured well enough to decide on.

Ethernet is the FRDM's only way to send data in Phase 1 (S-161), so this comes before the MQTT over TLS connection (S-164).

---

## Background

### Fault A: a reconnected cable is not detected (S-159)

- Cause, found in S-159: Zephyr's `phy_mii.c` marks the link as up before auto-negotiation is confirmed. If that check then fails, the driver believes the link is up, never checks again and never tells the network stack.
- **Zephyr has fixed this.** Commit `b11cb0df`, "fix link recovery after failed auto-negotiation" (upstream PR 129710, merged 18 December 2026), removes that one early assignment. Its description matches our defect.
- The fix is on Zephyr's main branch only. On 23 December 2026 the 4.5 release branch did not have it, and we pin 4.5.0 (ADR-0003).

### Fault B: `transmit DMA did not stop`

- Seen in 4 of 11 recorded startups on 23 December 2026, seconds after boot. After one, the clock was set normally. After another, clock sync failed at first and the board recovered without a reset.
- The driver prints it while it abandons a frame that was never sent. It does that in two cases: the link went down, or its transmit watchdog found a stuck frame. The log does not say which.

### Fault C: the link drops by itself

- Seen once on 23 December 2026, about 3 minutes after a power cycle: down for about 2 seconds, then up. Nobody touched the cable.
- Possible causes: cable, switch port, board power, or the driver. B and C may have the same cause.

Scanning and logging were unaffected in every case. The bench firmware was S-166 with the S-167 fix; older firmware was not checked for B or C.

---

## Decisions already made

1. Zephyr 4.5.0 is pinned (ADR-0003).
2. The FRDM scans and logs whether or not a network is up. Nothing here may delay that.
3. Phase 1 has no backup path beside Ethernet (S-161).

## Decisions made in this story

1. **Fix for fault A:** carry the upstream one-line fix as a patch file in our repository, applied to the pinned Zephyr tree by `firmware/ci.sh` (tech lead, 23 Dec 2026, over waiting for a Zephyr release or working around it in our code).
2. The patch step does nothing if the fix is already there, and **fails the build** if the patch no longer applies. The patch is removed when we move to a Zephyr release that has the fix. The board image is built outside `ci.sh`, so its build also stops with a clear message if the Zephyr it uses lacks the patch.
3. **Faults B and C are measured before anything is changed**, in the order of the test plan: cable and port first, driver last.
4. If B or C needs more than a setting or this patch, the finding is recorded and the fix is its own story. No driver is rewritten here.
5. Driver debug logging is used in bench builds only, never by default.
6. **The board gets one fixed MAC address, made from the chip's own ID** (tech lead, 23 Dec 2026; answers S-159's open question 1). Zephyr's `nxp,unique-mac` does it in the board overlay. The address is marked as locally administered: unique on a site's network in practice, not guaranteed worldwide.

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/patches/` | New: the upstream patch, with its commit and author, and a short note on when to remove it |
| `firmware/scripts/apply_zephyr_patches.sh` | New: apply the patches to a Zephyr tree; safe to run twice |
| `firmware/ci.sh` | Run it after fetching Zephyr, also when the tree comes from the cache |
| `firmware/app/CMakeLists.txt` | Refuse to build a board image without the patches |
| `firmware/app/boards/frdm_mcxn947_mcxn947_cpu0.overlay` | Fixed MAC address instead of a random one |
| `docs/stories/S-159-frdm-ethernet-bringup.md` | Note that the known defect and the MAC question are handled here |
| `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` | Updated in the same PR |

`.github/workflows/` is not changed.

---

## Interfaces touched

None. No change to `interfaces/`.

---

## Acceptance criteria

1. Bench: with the board running, the cable is unplugged for at least 10 seconds and reconnected, 10 times. Each time the link, address and clock come back within 2 minutes without a reset.
2. Bench: a board started with no cable gets its link, address and clock within 2 minutes of the cable being connected.
3. Fault B: the count over 20 startups is recorded, together with whether the watchdog or a link drop caused each one, and whether the network recovered.
4. Fault C: drops per hour are recorded for the present cable and port, and for a different cable and port.
5. The spec ends with a finding for B and C: cause and remedy, or what is ruled out and what to try next.
6. Scanning and logging show no errors or skipped scans in any test.
7. A second `firmware/ci.sh` run on an already patched tree passes. CI passes with the 80 % coverage gate, and the FRDM image builds.
8. Bench: the MAC address is the same after a reset, and the board gets an address with it.

---

## Test plan

Each step decides the next. No network addresses or identifiers go into the repository.

1. **Baseline:** record the console with the present cable and port, untouched, for at least one hour.
2. **Cable and port:** the same with another cable and another port. If the drops stop, C is not a firmware fault.
3. **Power:** if they continue, the same from another USB supply. If that changes the result, it goes to the EE.
4. **Startups:** 20 resets with driver debug logging on, for criterion 3.
5. **Patch:** build with it, then criteria 1 and 2. The same 20 startups again, to see whether it changes B.
6. If B remains, compare our pinned driver with newer upstream changes and record the finding.

The tech lead moves cables and power. The rest can be done over USB. There is no unit test: the fault is in Zephyr's driver for hardware that `native_sim` does not have.

---

## Bench results so far, 23 Dec 2026

On the FRDM-MCXN947 with the present cable and port. "Patched" means with the fix for fault A.

**Fault B, startups with `transmit DMA did not stop`:**

| Image | Logging | Startups | With the error |
|---|---|---|---|
| Unpatched | normal | 20 | 10 |
| Patched | normal | 50 | 40 |
| Unpatched | driver debug | 20 | 0 |
| Patched | driver debug | 20 | 0 |

- It is much more common than the first 11 startups suggested, and it exists without the patch. The patch does not make it more frequent: in 60 further startups, alternating both images in groups of ten with the same fixed MAC address, it came in 26 of 30 without the patch and 25 of 30 with it.
- It comes 0.2 seconds after the PHY reports the link up, with no link drop in between, so the transmit watchdog causes it: the first frame is never sent. A second frame is often abandoned 3 to 5 seconds later.
- The board then gets its address after about 12 seconds or more, instead of 2 to 3. Of 10 affected unpatched startups recorded for 14 seconds, 5 had an address by then; the recordings are too short to say when, or whether, the others got one. The one startup followed for six minutes did recover.
- Driver debug logging hides it, so it depends on timing. A 1 ms pause between enabling the transmitter and announcing the link did not help (12 of 20, against 14 of 20 without), so that is not the cause.

**Fault C, link drops:** none in a 25-minute recording. In 4 of the 40 debug startups the PHY itself reported the link down for 2 to 3 seconds, within 16 seconds of the start, on both images. The PHY sees the physical link, so the transmit driver is not the cause; cable, port, power and PHY remain.

**Clock sync:** in the same 25 minutes, 5 of about 25 time requests timed out, each recovering within two minutes. A PC got 40 of 40 answers from the same time server later that day.

**First cable test (patched image, 3 unplug and reconnect rounds):** the link came back by itself 3 of 3 times, 16 to 20 seconds after it was lost, the time the cable was out. Once it dropped again for about a second. No reset, no scan errors. **This is not a pass:** the board had no network address before the test and never got one in 14 minutes, so recovery of the address and clock was not tested.

**No address after many restarts:** in 5 further startups the board got no address within 22 seconds, 3 of them without the driver error. Its Ethernet registers, read by debugger, show frames leaving the transmit DMA and frames being received. The likely cause is the bench itself, not proven: the board takes a new random MAC address at every start (S-159, open question 1), so about 140 restarts in one day asked the router for about 140 addresses on a network with at most 254. The address times measured late that day may be affected too, so the 12 seconds above is not reliable; the counts of the driver error do not depend on the router.

**With the fixed MAC address:** the address was the same after a reset, and the board got an IP address in all 3 startups checked, after 11 to 15 seconds, without a router restart. That fits the router having run out of addresses, but does not prove it.

**Second cable test (patched image, fixed MAC, 4 rounds of 21 to 30 seconds):** link and address came back every time without a reset. The clock was set again 58 to 85 seconds after the link in rounds 2 to 4, after one failed time request each. In round 1 no request failed, so nothing was logged. 720 scans, none skipped, no errors. The link dropped once more for about a second just after a reconnect in one round, probably the plug being moved. **4 of the 10 rounds of criterion 1 are done, all passed.**

**Third cable test (same image, same cable, 23 Dec 2026):**
- **Started with no cable:** the cable was connected 58 seconds after the start. The address came 12 seconds later and the clock 72 seconds later, without a reset, although the first frame got stuck here too. **Criterion 2 is met.**
- **5 rounds of 15 to 31 seconds:** link and address came back every time without a reset, and the clock kept working. A tenth round followed in a separate recording of the same run, with the same result. With the second test that makes 10 of 10. **Criterion 1 is met.**
- 1,231 scans, none skipped, no errors. No link drop other than the ones made by hand in about 20 minutes. Time requests still fail now and then with the link up.

---

## Findings

**A, reconnecting: fixed** by Zephyr's own patch.

**B, first frame stuck at startup: fixed later, in [S-173](S-173-first-network-message.md)** (26 Dec 2026). At the time of this story the cause was not found. It costs about 10 seconds at most starts. In all 4 fixed-MAC startups recorded long enough to see it, the board then got online by itself. Ruled out: a link drop, the patch, and a missing 1 ms pause at link-up. It disappears with driver debug logging, so it is a timing fault in the first transmission after link-up. Try next: read the transmit descriptors and the DMA state at the moment the watchdog fires, and compare with newer upstream driver code. This needs its own story (decision 4).

**C, short link drops: not explained.** The PHY itself reports them, so our code and the transmit driver are not the cause. One came 3 minutes after a start before this story, with nobody touching the cable, and 4 in 40 startups came within 16 seconds of the start. About 65 minutes of later recordings show none, except for a second or so right after some reconnects. Another cable, port and power supply were not tried, so criterion 4 is only partly met.

---

## Out of scope

- MQTT, TLS and any broker (S-164).
- Moving to a newer Zephyr version.
- The cause of fault B, which gets its own story (decision 4).
- A second network path (Wi-Fi, 4G).

---

## Open questions

None.

---

## PR checklist notes

- Title: `fix(firmware): recover Ethernet after a dropped link (S-168)`
- Branch: `feature/S-168-frdm-ethernet-reliability` from `develop`.
