# S-166: Load the FRDM's certificates

**Story ID:** S-166
**GitHub issue:** #354 (labels `story`, `firmware`)
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1. Device identity for the outbound connection only: no control, no actuation, no new signal. Nothing under `firmware/src/safety/` is touched.
**Review flags:** one approval from a non-author collaborator. No `safety` label.

---

## Goal

A bench script signs the board's certificate request and packs the certificates into one file. The FRDM reads them at boot, checks that they belong to it, and has them ready for the TLS connection (S-164).

| Story | Content |
|---|---|
| S-162 | MQTT publisher logic. Done |
| S-163 | The device key and the certificate request. Merged; bench-checked with this story |
| **S-166 (this one)** | Load the device certificate and the broker's CA certificate |
| S-164 (proposed) | MQTT over TLS connection and wiring into the application, against a local test broker |

---

## Background

Read from the Zephyr 4.5.0 source and this repository. **None of it has been tried on the board.**

- The device accepts no input (S-163), so a certificate cannot be typed or sent to it. It has to be put into flash with the debug probe, as the firmware is.
- Certificates are public. They need protection against damage, not against reading. The private key is not involved: it stays in the board (S-163).
- **The two certificates can come from different CAs.** Our CA signs the device certificate. The other certificate is the one the device uses to check the broker, and AWS IoT Core presents an Amazon certificate, not one of ours. So the device cannot assume that one CA covers both.
- Zephyr's secure storage limits an entry to 128 bytes by default, too small for a certificate, and raising the limit costs stack on every key operation. A plain partition is simpler.
- The internal flash is fully allocated again after S-163, so a new partition needs room from the firmware slots.
- `esp32/app/provision.py` did this for the ESP32, but it loads a private key made on the PC. That is what ADR-0005 decision 1 avoids, so it is not reused.

Found while building it:

- **The broker's CA certificate must use P-256**, because that is the only public key type the firmware is built to read. An RSA certificate is reported as unreadable. Amazon publishes both kinds; which one the broker needs is for S-164.
- **The FRDM's hardware CRC driver cannot continue a CRC.** Zephyr 4.5.0 uses the chip's CRC unit on this board, and there `crc32_ieee_update()` gives a wrong result when it continues an earlier CRC, so the first bench run called good certificates "damaged". `native_sim` uses the software version and cannot show this. The image's CRC is now one call over the whole image. The flash log already makes one call per frame and the link library has its own CRC code, so neither is affected.

---

## Decisions already made

1. Our own offline CA signs device certificates (ADR-0005 decision 3); they last about 5 years and are renewed by hand (decision 7).
2. No keys, certificates or passwords in the repository (ADR-0005 rule 9).
3. The device accepts no input, the certificate's common name is the device ID, and a failure never stops scanning or logging (S-163).

## Decisions made in this story

1. **Loading:** the script writes one Intel HEX file that holds only the certificate partition, and the bench flashes it with the debug probe. The firmware image stays the same for every board, and new firmware does not need new certificates (tech lead, 23 Dec 2026, over building them into each board's firmware).
2. **Partition:** 16 KB of internal flash just below the key partition. Each firmware slot gives up 8 KB (968 KB to 960 KB, still equal). **The key partition does not move**, so a key already on a board is kept.
3. **Format:** a header with a marker, a version, both lengths and a CRC-32, then the two certificates in DER. The CRC covers the whole image with its own field as zero. It finds damage; it is not a security check.
4. **Checks at boot**, each with its own error: nothing loaded, damaged data, unreadable certificate, common name is not this device's ID, certificate does not match this device's key.
5. The device does not check the device certificate against a CA (see Background); the script does that before it writes the file. It does not check dates either, because the clock may not be set at boot. Date checks belong to S-164.
6. The log says only that the certificates are usable, or which check failed. No certificate is printed.
7. **Throwaway development CA:** the script can make one, in a folder outside the repository, clearly named as a development CA. It refuses to write anywhere inside the repository. It is for bench units and the local test broker only, never for a site unit.

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/src/communications/device_certs.c`, `.h` | New: read, check and hand out the two certificates |
| `firmware/app/src/main.c` | Check the certificates after the key is ready |
| `firmware/app/Kconfig` | An option for the feature |
| `firmware/app/boards/frdm_mcxn947_mcxn947_cpu0.overlay`, `.conf` | The certificate partition, certificate parsing |
| `firmware/cmake/tank_app_sources.cmake` | Add the source where the option is on |
| `firmware/scripts/provision_device.py` | New: make a development CA, check and sign a request, write the HEX file. Uses `openssl` |
| `firmware/tests/communications_device_certs/` | New ztest suite. Its certificates are made during the test, not stored |
| `.gitignore` | Add `*.crt`, `*.csr`, `*.der`, `*.srl` (only `*.pem` and `*.key` are covered today) |
| `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md` | Updated in the same PR |

---

## Interfaces touched

None. No change to `interfaces/`.

---

## Acceptance criteria

1. With matching certificates loaded, the device reports them usable and hands out both.
2. Each case in decision 4 gives its own error, and scanning and logging continue.
3. The script refuses a request whose signature is wrong or whose common name is not the device ID it was given.
4. The script never handles a device's private key, and refuses to write inside the repository.
5. The flash log and key partitions keep their address and size.
6. No certificate, request, device ID or CA key from a real board is in the repository or the PR.
7. `firmware/ci.sh` passes with the 80 % coverage gate, and the `frdm_mcxn947/mcxn947/cpu0` image builds. Its flash and RAM figures are recorded in the PR and compared with S-163 (321,800 B and 112,728 B).
8. Bench: the board accepts its own certificates, still does after a reset, a power cycle and a normal reflash, and rejects a file made for another device ID.

---

## Test plan

- **Unit (ztest, `native_sim`):** every case in decision 4, lengths that run past the partition, and the good case.
- **Script:** run locally from request to HEX file, with a development CA, a tampered request and a wrong device ID. `firmware/ci.sh` has no Python test step, so the results go in the PR.
- **Build:** both targets.
- **Bench (tech lead):** criterion 8, after S-163's bench check. Flash with USB-only power. `DIR` is a folder outside the repository.
  1. Flash the firmware on a board with no certificates. The console says `device certificates not usable`, `none loaded`, and scanning goes on.
  2. `python firmware/scripts/provision_device.py dev-ca --out DIR/ca`
  3. `python firmware/scripts/provision_device.py pack --csr DIR/device.csr --device-id ID --ca-cert DIR/ca/dev-ca.crt --ca-key DIR/ca/dev-ca.key --broker-ca DIR/ca/dev-ca.crt --out DIR/board`
  4. Flash `DIR/board/certs.hex` with LinkServer, without a full chip erase, and reset. The console says `device key found`, then `device certificates usable`.
  5. The same after a reset, a power cycle and a normal reflash of the firmware.
  6. A file made for a second board is refused with `for another device`.

---

## Bench results, 23 Dec 2026

On the FRDM-MCXN947, on USB, with a throwaway development CA:

- With an empty certificate partition the board boots, reports `none loaded` and keeps scanning.
- The key made on the first boot is the same after a reset and after reflashing the firmware (S-163), and `openssl` accepts the request.
- Flashing the certificate file with LinkServer writes one 8 KB sector and leaves the key alone.
- A file made for another device is refused with `for another device`; the board's own is `usable`, also after a reset, a firmware reflash and a power cycle, so the key survives all three too.
- Seen on the way, not part of this story: in 4 of 11 recorded startups the Ethernet driver logged `transmit DMA did not stop`, and the clock could take longer to be set. The one followed for six minutes had a failed clock sync and a two-second link drop, then recovered without a reset. The cause is not investigated.
- **Not done:** a comparison of the flash log before and after.

---

## Out of scope

- TLS, MQTT, any broker, and checking certificate dates (S-164).
- The real CA: creating it and keeping its key offline is the tech lead's.
- Hardware protection of the key, signed boot and locking the debug port. All are still required before a unit goes to a site.
- The register of devices and the QR label (ADR-0005).
- Any AWS resource or cloud account.

---

## Open questions

None. All were answered on the bench (below).

Later, locked debug ports (ADR-0005 decision 8) will make renewing a certificate harder. That is for the locking story to solve.

---

## PR checklist notes

- Title: `feat(firmware): load and check the FRDM's certificates (S-166)`
- Branch: `feature/S-166-frdm-certificates` from `develop`.
