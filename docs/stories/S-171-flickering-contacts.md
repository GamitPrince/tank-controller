# S-171: A flickering alarm contact reads as alarm

**Story ID:** S-171
**GitHub issue:** #366 (labels `bug`, `firmware`, `safety`, `sev-critical`)
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1, read-only. Only the way a contact's samples are judged changes. Nothing is driven and there is no new signal. The hardwired safety chain works by itself and does not depend on this code.
**Review flags:** `safety` label. **The EE (@gamitriyan-del) must approve**: the change is in `firmware/src/safety/` (CODEOWNERS). `interfaces/` is not changed.

---

## Goal

A safety or alarm contact that is not steadily closed reads as alarm, and every alarm is in the records.

---

## What is wrong today

Both errors were measured by running the current code with a sample every 10 ms and a record every second.

**1. A flickering contact reads healthy.** A contact that was open for 140 ms of every 150 ms read healthy in all 60 records of a minute. Every sample that matches the last confirmed state refreshes it, although `level_switch.h` promises the opposite. A loose terminal can behave like this, or a float switch right at its limit.

**2. A short alarm can be missing.** A record shows the state at one moment of each second. An alarm that starts and ends between two records is lost:

| Contact open for | Alarm missing from the records |
|---|---|
| 0.3 s | 70 of 100 cases |
| 0.5 s | 50 of 100 cases |
| 0.9 s | 10 of 100 cases |
| 1 s or longer | never |

In the same way, a contact that changes every 0.25 s can read healthy in every record.

---

## Decisions already made

| Decision | Source |
|---|---|
| A flickering alarm contact reads as alarm | Tech lead, 24 Dec 2026. The EE confirms it by approving the pull request |
| Channels 1, 2 and 10 to 15 are normally closed with 200 ms debounce, 3 to 9 normally open with 5 s. The two are not harmonised | EE and tech lead, 20 Nov 2026 |
| One record per second | ADR-0003 amendment 4 |
| Stale data is never shown as live | AGENTS.md section 7 |

## Decisions proposed here

**Safety and alarm contacts (channels 1, 2 and 10 to 15)**

1. **Alarm: once the contact has been open for 0.2 s in total.** Today it must be 0.2 s in one piece. Short breaks now add up until the contact has been closed for 2 s without a break. A contact that opens and stays open gives its alarm after 0.2 s, as today.
2. **Healthy again: once the contact has been closed for 2 s without a break.** Today it is 0.2 s. 2 s is longer than the time between two records, so every alarm is in at least one.
3. After a start, 0.2 s closed is enough for the first healthy state, as today.

**Equipment contacts (channels 3 to 9)**

4. A sample refreshes the state only after the state has held for the 5 s debounce. A contact that flickers keeps its last state, and its records say `stale` after 9 s. One pulse of 4 to 5 s can also make one record `stale`; the state itself stays right.

**What it costs:** a contact that is only loose, or that vibrates, gives an alarm. An alarm clears 2 s after the contact closes.

**Simulated with this rule:** 4,020 flicker patterns with breaks less than 2 s apart all gave the alarm in time, and no later record read healthy. The same held when the flicker began with the first sample after a start. No alarm of 0.21 s or longer was missing. Single breaks of up to 0.2 s, 2 s apart, gave no false alarm.

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/src/safety/level_switch.c`, `.h` | The rule, the 2 s as a named constant, and the description |
| `firmware/tests/safety/`, `firmware/tests/safety_alarm/` | New tests. Two old tests expect "no state" from a contact that flickers from the start; they will expect alarm |
| `firmware/tests/equipment_status/` | New test for the flickering equipment contact |
| `firmware/tests/app_tank_app/` | A short alarm between two records is in the flash log |
| `firmware/app/src/main.c` | A build check that the 2 s stay longer than the time between two records (added during the work) |
| `firmware/bench/README.md` | The short-alarm check |
| `AGENTS.md` sections 5 and 10, `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` | Updated in the same PR. The story table in the last one is split by blank lines since S-158, so GitHub shows those rows as plain text; they are joined again |

About 300 changed lines, in one pull request.

---

## Interfaces touched

None. The signal list keeps its 200 ms and 5 s. The 2 s is a constant in the firmware.

---

## Acceptance criteria

1. A contact that opens and stays open reads alarm after 0.2 s, at most one sample late, as today.
2. Breaks less than 2 s apart read as alarm once they add up to 0.2 s. The alarm stays, and stays live, until the contact has been closed for 2 s. This also holds from the first sample after a start.
3. A single break shorter than 0.2 s, with at least 2 s closed before and after it, changes nothing.
4. Every alarm longer than 0.2 s by one sample (10 ms) or more is in at least one record, at whatever moment of the second it starts.
5. A flickering equipment contact keeps its state and turns `stale` after 9 s. It is live again after 5 s without a change.
6. When samples stop, contacts turn `stale` as before: after 0.4 s and 9 s.
7. CI passes with the 80 % coverage gate, and the FRDM image builds.
8. **Bench:** the new image runs for 10 minutes with steady contacts and no false change. A wire lifted from ground for about half a second gives an alarm in the records, 10 times out of 10.

---

## Test plan

1. `native_sim` with ztest: criteria 1 to 6, with the ids and times from the signal list. Broken versions of the rule must each fail a test.
2. Bench on the real board with USB power, a ground wire in place of the optocoupler board, and the test broker: criterion 8.
3. The EE's 24 V test through the optocoupler board (P1-05, P1-09) then covers this rule too.

---

## Result (24 Dec 2026)

**Tests:** all 299 tests pass on `native_sim`, 7 of them new. 14 broken versions of the rule, one of them the old code, each fail a test. The FRDM image builds: 472,112 bytes of flash and 144,600 bytes of RAM (44 %).

**Bench,** on the real board with USB power. The records were read at the test broker:

| Test | Old code | New rule |
|---|---|---|
| 100 short alarms of 0.215 to 0.9 s, each at another moment of the second | 56 missing from the records | None missing |
| A contact that flickers for 40 s, with four patterns (open and closed in turn for 140 and 10 ms, 10 and 140, 250 and 250, 100 and 100) | All 154 records healthy and live | All 154 records alarm and live |
| Single breaks of 0.19 s, every 3 s | No change | No change |
| An equipment contact that flickers for 30 s | Stays live | Keeps its state and is `stale` after 9 s. Live again 5 s after the end |

- **Steady contacts:** 17 minutes with A2 on ground and the other 14 open. No contact changed, no record is missing, and the longest gap between two samples was 10 ms.
- **By hand:** the A2 wire was pulled out 11 times, and all 11 alarms are in the records. A hand is too slow for half a second: the wire was out for 2 to 44 s. The board therefore did the short alarms itself. A throwaway test build, which is not in the repository, switched the internal pull resistors of free input pins at exact times. No pin was an output.
- Channel 2 (A3) also read closed once, for 4 s, while the A2 wire was out. Most likely the A3 wire was plugged in by mistake.

**Added during the work:**
- A gap of more than 0.4 s in the samples does not count as closed. The 2 s start again after it.
- `main.c` has the build check named above.

**Size:** about 560 changed lines instead of 300. More than two thirds are tests and this spec.

---

## Out of scope

The debounce times in the signal list. An alarm that stays until someone resets it. Alarm rules and alarm history in the backend. The PT100s and the 4-20 mA inputs.

---

## Open questions `[Confirm]`

1. EE: is 2 s without a break right for clearing an alarm? It must be longer than 1 s.
2. EE: is it right that short breaks add up? Vibration can then raise an alarm.

---

## PR checklist notes

Title `fix(firmware): read a flickering alarm contact as alarm (S-171)`, branch `bugfix/S-171-flickering-contacts`, `Closes #366`, `safety` label.
