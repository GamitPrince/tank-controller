# S-163: FRDM device key and certificate request

**Story ID:** S-163
**GitHub issue:** #352 (labels `story`, `firmware`)
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1. Device identity for the outbound connection only: no control, no actuation, no new signal. Nothing under `firmware/src/safety/` is touched.
**Review flags:** one approval from a non-author collaborator. No `safety` label.

---

## Goal

The FRDM makes its own private key once, keeps it across resets, never gives it out, and prints a certificate request (CSR) that our CA can sign (ADR-0005 decision 1, as amended on 23 Dec 2026).

Loading the signed certificate is split into its own story to keep each PR reviewable:

| Story | Content |
|---|---|
| S-162 | MQTT publisher logic. Done |
| **S-163 (this one)** | The device key and the certificate request |
| S-166 (proposed) | Load the signed device certificate and the CA certificate onto the board, with a bench script and a throwaway development CA |
| S-164 (proposed) | MQTT over TLS connection and wiring into the application, against a local test broker |

---

## Background

Read from the Zephyr 4.5.0 source and this repository. **None of it has been tried on the board.**

- Zephyr's TLS sockets accept a private key that stays inside PSA (`TLS_CREDENTIAL_PRIVATE_KEY_PSA`): the handshake asks PSA to sign and never sees the key. Mbed TLS can write a CSR.
- **The flash log uses the whole 8 MB external flash** (`tank,log-partition` is the board's `storage_partition`), so the key needs its own space.
- **Zephyr's default encryption of stored keys is not secure here.** Its key comes from the device ID, which is public: it is in the MQTT topic and on the QR label. Zephyr marks this option "not secure".
- The chip has a hardware random number generator and a security block (ELS) that Zephyr has drivers for. Whether they can protect a stored key from Zephyr is not verified.

Found while building it:

- **The internal flash was fully allocated**: the board file gives all 2 MB to the bootloader and two firmware slots. Each slot gives up 16 KB (984 KB to 968 KB, still equal for MCUboot) and the key gets the last 32 KB.

---

## Decisions already made

1. The key is made on the board and never leaves it (ADR-0005 decision 1).
2. Our own offline CA signs it (ADR-0005 decision 3).
3. Site units have signed boot and a locked debug port (ADR-0005 decision 8). Not built yet.
4. No keys, certificates or passwords in the repository (ADR-0005 rule 9).

## Decisions made in this story

1. Key type: ECDSA on curve P-256.
2. The key is a persistent PSA key that allows signing only. It is not exportable, so PSA refuses to give it out.
3. It is stored in a small partition of the chip's **internal** flash, not on the external flash chip, which can be read by clipping onto it.
4. The key is made only when this device never had one, which a separate storage entry records. If the key is missing after it was made, or the store cannot be read, the device reports an error and does **not** make a new key, because that would silently change its identity.
5. The CSR's common name is the device ID (S-061).
6. The CSR is printed on the serial console only in a build with a provisioning option turned on, which is off by default. A CSR is public, but it contains the device ID. The device accepts no input.
7. A key failure never stops scanning or logging.
8. **Protection of the stored key** (tech lead, 23 Dec 2026): Zephyr's standard secure storage now. Anyone who can read the internal flash can recover the key, so this is for bench units only. Hardware-backed protection is its own story and is **required before any unit goes to a site**. The key is still made on the board, so ADR-0005's provisioning-PC fallback is not used. **Done in S-174:** the stored key is now encrypted with a key from the chip itself.

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/src/communications/device_key.c`, `.h` | New: open or make the key, write the CSR as PEM |
| `firmware/app/src/main.c` or `firmware/src/app/tank_app.c` | Prepare the key as a boot step after scanning has started |
| `firmware/app/Kconfig` | The provisioning print option |
| `firmware/app/boards/frdm_mcxn947_mcxn947_cpu0.overlay`, `.conf` | The key partition, PSA and storage options |
| `firmware/cmake/tank_app_sources.cmake` | Add the source on boards with networking |
| `firmware/tests/communications_device_key/` | New ztest suite on simulated flash |
| `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` | Updated in the same PR |

---

## Interfaces touched

None. No change to `interfaces/`.

---

## Acceptance criteria

1. The first boot makes a key; every later boot uses the same one.
2. Exporting the private key is refused.
3. The CSR is valid PEM, carries the device ID as its common name, and its signature verifies against the device's public key.
4. A damaged or unreadable store gives an error, no new key is made, and scanning and logging continue.
5. The private key never appears in a log line, and the CSR is printed only in a provisioning build.
6. The flash log's partition and its contents are unchanged.
7. `firmware/ci.sh` passes with the 80 % coverage gate, and the `frdm_mcxn947/mcxn947/cpu0` image builds. Its flash and RAM figures are recorded in the PR and compared with S-159.
8. Bench: the board keeps the same public key across a reset, a power cycle and a normal reflash, and `openssl req -verify` accepts its CSR.

---

## Test plan

- **Unit (ztest, `native_sim`):** first use, reopen, export refused, CSR contents and signature, damaged store, buffer too small, bad device ID.
- **Build:** both targets.
- **Bench (tech lead):** criterion 8. A full chip erase destroys the key by design; the board then needs a new certificate.
  1. Build with `-DCONFIG_TANK_PROVISIONING_CSR=y` and flash. The console says `device key made`, then prints the request. Save it as `device.csr`, outside the repository.
  2. `openssl req -in device.csr -verify -noout` accepts it, and `openssl req -in device.csr -pubkey -noout` gives the public key.
  3. Reset, power cycle, then reflash the same way. Each time the console says `device key found` and step 2 gives the same public key.
  4. Scans keep being logged throughout.

---

## Out of scope

- Loading certificates (S-166), and TLS, MQTT and any broker (S-164).
- Signed boot and locking the debug port (ADR-0005 decision 8).
- The real CA. Creating it and keeping its key offline is the tech lead's.
- Any AWS resource or cloud account.

---

## Open questions

1. `[Confirm]` That a normal reflash leaves the key partition alone. To be checked on the bench (criterion 8).

---

## PR checklist notes

- Title: `feat(firmware): make the FRDM device key and certificate request (S-163)`
- Branch: `feature/S-163-frdm-device-key` from `develop`.
- No key, CSR or device ID from a real board goes into the repository or the PR.
