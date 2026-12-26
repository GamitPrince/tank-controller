# S-173: The first network message after a start often gets stuck

**Story ID:** S-173
**GitHub issue:** #370 (labels `bug`, `firmware`, `sev-low`)
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1, read-only. Only the board's own network driver changes. No new signal, nothing is controlled.
**Review flags:** one approval from a collaborator other than the author. No `safety` label: nothing in `firmware/src/safety/` changes.

---

## Goal

The FRDM gets its network address within 2 seconds after its link comes up, at every start.

Today the first message often never leaves the board, and the next one is usually lost too. The address then comes about 14 seconds after the start instead of 2. No record is lost, because scanning and logging do not wait for the network. S-168 found this as fault B, without the cause.

---

## Decisions already made

| Decision | Source |
|---|---|
| Zephyr 4.5.0 is pinned | ADR-0003 |
| Zephyr's own fixes are carried as patch files in `firmware/patches/`. A board image does not build without them | S-168, tech lead, 23 Dec 2026 |
| Fault B gets its own story | S-168 decision 4 |

## Found on the real board first (26 Dec 2026)

Throwaway versions of the driver, not in the repository, recorded what the hardware does.

| Question | Answer |
|---|---|
| What happens? | When the link comes up, the driver writes one register twice within about 0.5 µs: transmitter and receiver off, then on with the new speed. The hardware often loses the second write |
| How does it look? | The same in every stuck start: the register reads "on", but the transmitter behaves as if it were off, and the message waits in front of it |
| Why does the hardware lose it? | It needs up to four cycles of its Ethernet clock to take over a write. Before the first link that clock is set for 10 Mbit/s, so four cycles are 1.6 µs. ST gives this rule for its chips of the same Ethernet family ([its driver](https://github.com/STMicroelectronics/stm32f4xx-hal-driver/blob/master/Src/stm32f4xx_hal_eth.c), "at least four TX_CLK/RX_CLK clock cycles"). NXP's manual was not checked |
| Why did the driver's debug logging hide it? | Its log lines come exactly between the two writes |
| Why is the second message lost too? | After giving up on the first one, the driver starts its queue again at the beginning, but the hardware is still further on and never sees the next message. This happens only after a stuck message |
| Does it happen when the cable comes back? | Not at 100 Mbit/s: 0 of 11 simulated reconnects with the unchanged driver. The clock then already runs ten times faster. On a 10 Mbit/s port it could |
| Since when? | A Zephyr change of 10 Sep 2026 (`b099a89cf`) split one write into two. It is in 4.5.0 and still in Zephyr's newest version on 26 Dec 2026 |

Starts of the same firmware, with only the time between the two writes changed:

| Two writes | Starts | First message stuck |
|---|---|---|
| As in Zephyr 4.5.0 (0.5 µs apart) | 35 | 13 |
| At least 1.2 µs apart | 40 | 0 |
| Only one write | 5 | 0 |

Two cures were tried in the full bench firmware. A reconnect was simulated by switching the board's network chip off and on.

| Cure | Starts with the address within 0.7 s after the link | Simulated reconnects |
|---|---|---|
| A pause of 10 µs between the two writes | 24 of 24 | 11 of 11 |
| Zephyr's other driver for this chip | 12 of 12 | 11 of 11 |

---

## Decisions proposed here

1. **The driver waits 10 µs between the two writes.** That is six times what the rule asks for at the slowest speed. It happens only when the link changes.
2. **This is our own patch, one line of code.** Zephyr has no fix yet, and our rule from S-168 allows only fixes that Zephyr has accepted. The rule changes to: Zephyr's own fix if there is one; otherwise our own, as small as possible, proven on the board, and removed as soon as Zephyr has one.
3. **Not chosen: Zephyr's other driver.** It works and needs only a setting, and a proposal to make it Zephyr's default for this chip is under review. But it replaces the whole network driver, so every network test since S-159 would have to be done again. And its newest version also writes this register twice in a row at the first link, so the fault could come back there.
4. **A start check for the future:** the bench guide gets a short check, to repeat after every change of the Zephyr version or the network driver.

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/patches/0002-enet-qos-mac-write-gap.patch` | New: the pause, with the reason |
| `firmware/patches/README.md` | The patch, and the changed rule of decision 2 |
| `firmware/app/CMakeLists.txt` | Comment only: the check for missing patches covers this one too |
| `firmware/bench/README.md` | The start check |
| `docs/stories/S-168-frdm-ethernet-reliability.md` | Fault B: a note that this story fixes it |
| `AGENTS.md` section 10, `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` | Updated in the same PR |

One pull request, under 300 lines.

---

## Interfaces touched

None.

---

## Acceptance criteria

1. **Bench:** in 40 starts in a row, the console shows the address within 2 seconds after the link, and the driver never gives up on a message.
2. **Bench:** the same when the cable is plugged in after the start (3 times), and when it is unplugged and plugged in again (3 times).
3. **Bench, 10 minutes with the test broker:** every record arrives, no scan is skipped, and no contact sample is late.
4. A board image does not build on a Zephyr without the patch. Applying the patches twice does no harm.
5. CI passes, and the FRDM image builds.

---

## Test plan

1. On the real board with USB power and the test broker: criteria 1 to 3. The tech lead moves the cable for criterion 2; a live window says when. The rest runs without help.
2. Criterion 4 with an unpatched copy of Zephyr 4.5.0.
3. There is no unit test: the fault is in Zephyr's driver for hardware that `native_sim` does not have.

---

## Bench results (26 Dec 2026)

Real board, USB power, the bench image with the patch, the test broker of `firmware/bench/`.

| Criterion | Result |
|---|---|
| 1: 40 starts in a row | The address came 0.31 to 0.61 s after the link, every time. The driver never gave up on a message |
| 2: the network cable, moved by hand | Unplugged and plugged in again, three times: the address came 0.21, 0.14 and 0.37 s after the link. Plugged in after a start without the cable, three times: 0.11, 0.60 and 0.61 s. No message was given up |
| 3: 10 minutes with the broker | All 644 records arrived. No scan skipped, no contact sample late (63,001 samples), no driver error |
| 3, in addition: the whole flash log sent again during the cable test | 294,978 records of 617 starts, none missing, although the cable was out for up to 4 minutes |
| 4: a Zephyr without this patch | The build stops: `Zephyr lacks ...0002-enet-qos-mac-write-gap.patch`. With both patches it goes through |
| 4: applying the patches twice | The second time says `already applied` and changes nothing |

**Five records seemed lost at first.** The board had sent them and the broker had confirmed them. A test reader left over from S-172 had the same name as the new one, took over its connection for a moment and swallowed one message. This was repeated with the broker's log on, which shows it. The bench guide now warns about this.

The board waits for the correct time before it connects to the broker. Once in this test that took 3 minutes, because the public time server `pool.ntp.org` did not answer. It did not answer a PC on the same network either. That is not part of this story.

---

## Out of scope

- The driver's behaviour after a stuck message (the second loss). Nothing here gets stuck any more, and a bigger patch is harder to carry.
- Moving to another Zephyr version or to the other driver.
- Fault C of S-168, the rare short link drops.

---

## Open questions `[Confirm]`

1. Tech lead: may this be reported to Zephyr, so that they fix it and we can drop our patch? The report would be public, under the name of whoever sends it. It does not hold up this story.

---

## PR checklist notes

Title `fix(firmware): send the first network message at every start (S-173)`, branch `bugfix/S-173-first-network-message`, `Closes #370`.
