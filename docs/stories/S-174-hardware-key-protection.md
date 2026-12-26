# S-174: Hardware protection for the FRDM's device key

**Story ID:** S-174
**GitHub issue:** #372 (labels `story`, `firmware`)
**Component:** firmware (title scope `firmware`)
**Status:** approved by the tech lead and built, 26 Dec 2026
**Phase check:** Phase 1. Device identity for the outbound connection only: no control, no actuation, no new signal. Nothing under `firmware/src/safety/` is touched.
**Review flags:** one approval from a collaborator other than the author. No `safety` label.

---

## Goal

Someone who copies the FRDM's internal flash must not be able to get its private key.

Today they can. The board makes its own P-256 key (S-163) and Zephyr stores it encrypted, but the encryption key is made from the device ID. That ID is public: it is in the MQTT topic and on the QR label. S-163 decision 8 allows this for bench units only.

---

## Decisions already made

| Decision | Source |
|---|---|
| The key is made on the board and never leaves it | ADR-0005 decision 1 |
| Hardware protection is required before any unit goes to a site | S-163 decision 8 |
| Signed boot on all units, locked debug port on site units. **Not part of this story** | ADR-0005 decision 8 |
| A lost or unreadable key is an error. The board never makes a new one by itself | S-163 decision 4 |
| Nothing that cannot be undone: no fuses, no life cycle change, no debug lock, no writes to the chip's protected configuration pages | Tech lead, 26 Dec 2026 |

---

## The ways that were looked at

At every start the chip's boot ROM puts a secret into slot 0 of its security block (ELS). According to NXP it is different in every chip. Software can make other keys from it, but cannot read it.

| Way | How it works | On the board | Cost |
|---|---|---|---|
| **A. Storage key from the chip's secret** | The device key is stored as today, but its encryption key is made from slot 0 instead of the device ID | **Works**, with the full application and TLS | Small. Uses Zephyr's own option for this, no patch |
| **B. Key wrapped by the chip** | The ELS makes the key and gives out only an encrypted form. The private key is never in normal memory | Works when called directly. Zephyr 4.5.0 does not pass the normal calls on to it (error -135), so TLS cannot use it | Our own patch to NXP's code, to be kept up at every update |
| **C. Key made from the chip's secret at every use** | Nothing is stored | Works when called directly. TLS cannot use it either | The same patch. The key can be replaced only by a firmware change |
| **D. PUF block** | Gives a chip-unique key, but needs 1,000 bytes of its own data in flash | Works | More code than A for the same protection. If those bytes are lost, so is the key |
| **E. TF-M variant of the board** | A separate protected part of the firmware keeps the keys | Not tried | By far the largest change. In our version, its code for this board has no chip-unique key yet (it is marked as still to do) |

No way needs a step that cannot be undone.

## What each way protects against

| Attacker | Today | A and D | B and C |
|---|---|---|---|
| Copies the flash | **Gets the key** | Does not get the key | Does not get the key |
| Attaches a debugger to a running board | Gets the key | **Can still get the key**: it is in memory while it is used | Can use the key while attached. Reading it out was not tested |
| Puts changed firmware on the board | Gets the key | **Can still get the key**: that firmware can make the same storage key | Can use the key. Reading it out was not tested |

The last two rows need the locked debug port and signed boot, whichever way is chosen. **This story alone does not make a unit ready for a site.**

---

## Recommendation: way A

It closes the gap this story is about, with little code and no patch. B and C are better only against someone who already has a debugger or their own firmware on the board, and signed boot and the locked port are meant to stop those. B can be added later if Zephyr supports it.

---

## Checked on the real board (26 Dec 2026)

With throwaway images that are not in the repository, and throwaway keys in an unused part of the flash.

| Question | Answer |
|---|---|
| Can the key be stolen today? | **Yes.** A script with a flash copy and the device ID opened 68 of 68 entries and got the private key. It matched the public key |
| And with way A? | No. The same script opened 0 of 185 entries, and 0 of 2 from the full application |
| Is the storage key always the same? | Yes: 30 software restarts without a lost or changed key, and the same after resets and after loading other images |
| Can several threads use crypto at once? | **No, and not because of this story.** NXP's own lock does nothing in our Zephyr version, and two threads that interrupted each other crashed the board inside NXP's code. The application is safe: one thread at a time uses crypto, first at startup and then only for the connection |
| Does the application work with it? | Yes. It made a key, found it again after a restart, logged in to a test broker over TLS and delivered 45 messages |
| How long does it take? | Less than 0.1 ms for the storage key. A signature takes 12 ms |
| What happens if the storage key is wrong? | The key cannot be opened (error -149). The code of S-163 treats that as an error and makes no new key |

**One trap was found.** The chip mixes the register `ELS_KDF_MASK` and a state counter into every key it makes.

- NXP's code for way B changes this register and does not change it back. Keys stored before that could not be opened afterwards.
- With the register at its start value, the storage key also changed when the state counter moved on.
- With all bits of the register set, neither changed the key. Turning on a watchdog or the voltage warning did not either.

So our code must set the register itself each time.

**Not checked:**

- A real power cycle. All restarts were resets. (Done later with the finished code, see below.)
- A second board. That the secret differs from chip to chip is NXP's statement.
- Whether the secret stays the same after the life cycle is changed or the debug port is locked. That cannot be tried without a permanent change.

After these trials the board got its S-173 image back. Its own key and certificates were not touched and still work: it connected to the bench broker and delivered records.

## Checked with the finished code (26 Dec 2026)

| Criterion | Result |
|---|---|
| 2, flash copy | 0 of 2 entries opened, taken from a throwaway key |
| 3, same key | The same after 30 restarts, with a throwaway key and again with the board's real one, and after loading another build. After each of 3 power cycles the board opened its key and accepted the certificate that belongs to it, and then it connected to the broker with them |
| 4, 10 minutes over TLS | 735 records delivered, 161 of 161 messages read back. No scan skipped, no contact sample late (longest gap 10 ms) |
| 5 and 6, tests | 8 tests with a simulated security block. 21 broken versions of the code were each caught by a test |
| 6, on the board | With the old key still in flash, the new image said `device key not usable`, made no new key and went on scanning |
| 7, old option | The build stops with the reason |
| 8, local checks | 331 of 331 tests, 97.0 % coverage. cppcheck was left to CI |

The bench board has a new key and a new certificate from the bench CA. Its old ones were erased.

---

## Decisions

1. **Way A.** The storage key is made in the ELS from slot 0, a fixed label and the number of the stored entry. The slot used is cleared afterwards. NXP's lock is taken as its own code does, but it has no effect today: **only one thread at a time may use PSA crypto or TLS.**
2. **`ELS_KDF_MASK` is set to all ones for each derivation** and then put back. The label and this value must never change, or every unit loses its key. A comment and a test say so.
3. **No fallback.** If the chip cannot make the storage key, the device key is an error. Scanning and logging go on, as today.
4. **A board image with the old storage key does not build.** `native_sim` keeps it, because it has no security block.
5. **The present key is not converted.** Its old, badly protected copy would stay in the flash. The key area is erased, and the board makes a new key and gets a new certificate. For site units: only a key made with this firmware, in an erased key area.
6. **Order for site units:** first signed boot and the debug lock, then make the key. The story for those two must check on a board that may be lost whether the key survives them.

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/src/hardware/chip_storage_key.c`, `.h` | New. Makes the storage key and hands it to Zephyr's secure storage |
| `firmware/app/boards/frdm_mcxn947_mcxn947_cpu0.conf` | `CONFIG_SECURE_STORAGE_ITS_TRANSFORM_AEAD_KEY_PROVIDER_CUSTOM=y` |
| `firmware/app/CMakeLists.txt`, `firmware/cmake/tank_app_sources.cmake` | Add the source. Refuse a board build with the old storage key |
| `firmware/src/communications/device_key.h` | The comment "bench units only" |
| `firmware/tests/hardware_chip_storage_key/` | New tests with a simulated security block. Also: a key that cannot be opened gives an error and is not replaced |
| `firmware/bench/README.md` | How to erase the key area and provision again, and the flash-copy check |
| `AGENTS.md` section 10, `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` | Updated in the same PR |

One pull request, about 300 to 400 lines with tests and documents.

---

## Interfaces touched

None. No change to `interfaces/`, to the certificates' format or to the flash layout.

---

## Acceptance criteria

1. The storage key comes from the chip's secret. The device ID is not used for it.
2. **Bench:** with a flash copy and the device ID, the script that gets the key today opens no entry.
3. **Bench:** the device key is the same after 30 restarts, after 3 power cycles and after loading another build of the firmware.
4. **Bench:** the board connects over TLS with its new key and certificate and sends for 10 minutes. No scan is skipped and no contact sample is late.
5. The storage key stays the same when `ELS_KDF_MASK` or the state counter was changed before.
6. A key that cannot be opened, or a failing security block, gives an error. No new key is made, and scanning goes on.
7. A board build with the old storage key fails with a clear message.
8. CI passes with the 80 % coverage gate, and the FRDM image builds.

---

## Test plan

1. `native_sim` with ztest: criteria 5 and 6 with a simulated security block. Broken versions (register not set, slot not cleared, lock not released) must each fail a test.
2. Bench on the real board with USB power and the test broker: criteria 2 to 5. The flash copy is taken from a throwaway key only, never from the board's real one. For the power cycles the tech lead unplugs the USB cable, guided by a live window.
3. A build with the old option for criterion 7.

---

## Out of scope

Signed boot, the debug lock, firmware signing, any permanent change to the chip, ways B to E, replacing keys on site.

---

## Open questions `[Confirm]`

Questions 1 (way A) and 2 (replacing the bench board's key and certificate) were answered with yes by the tech lead on 26 Dec 2026.

3. Is there a second FRDM board? A few minutes with it would show that two chips make different storage keys.

---

## PR checklist notes

Title `feat(firmware): protect the device key with a chip-unique key (S-174)`, branch `feature/S-174-hardware-key-protection`, `Closes #372`. No key, certificate, device ID or address in the repository, the issue or the pull request.
