# S-195: The procedure for our own certificate authority

- **Story ID:** S-195 (issue: created after approval). Points: 2.
- **Status:** approved by the tech lead on 31 Dec 2026, with all five recommendations. Written
- **Component:** documents only. Title scope `docs`
- **Review flags:** one approval from a collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not changed.

## Goal

A written procedure for our own certificate authority (CA), as ADR-0005 decision 3 asks: make it offline, sign a device, renew and block a device, and restore the CA from its backup. A second person can follow it without the tech lead.

It is needed before the first deployment. This story makes no real CA and touches no cloud account.

## Phase check

Phase 1. The CA only decides which devices may send data to the cloud. Nothing here sends anything to a device or touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made

- **ADR-0005:** our own CA. Its key is offline, on an encrypted drive or a hardware token, and is used only to sign devices. The key has an encrypted backup in a separate place. A device's key never leaves the board. Device certificates last about 5 years and are renewed by hand.
- **S-191 and S-193:** AWS gets only the CA's certificate, never its key. A device registers itself at its first connection. To block a device, its certificate is set to inactive and never deleted.

## What was found

| Finding | What the procedure does about it |
|---|---|
| A stranger with the CA key can register devices of their own in our cloud | The key is only used on a computer without a network, and there is a section for a leaked key |
| Making a CA inactive at AWS stops new devices only. Registered ones go on working [1] | After a leak, every old certificate is blocked one by one |
| AWS does not say whether it checks the CA's end date [1][2] | No device certificate may outlast the CA |
| `provision_device.py pack` already checks a request, allows only `CN=<device ID>`, signs for 5 years and writes the file for the board | It is used as it is. It does not check how long the CA is still valid, so that is a step by hand |
| `provision_device.py dev-ca` writes its key unencrypted | It stays for the bench. The real CA is made with OpenSSL commands |
| An offline computer can have a wrong clock, and a certificate from the future is not valid yet | The clock is checked before every signing |

## Design

- **One CA signs the devices directly,** with a P-256 key like the devices.
- **The CA's certificate** may sign certificates only, and no further CAs.
- **The key file is encrypted too,** not only the drive, so a copy taken by mistake is useless without the passphrase.
- **A private list of devices** is kept outside this repository: device ID, serial number, dates, and whether it is blocked. No key is in it.
- **The new document** `docs/certificate-authority.md` has numbered steps for: make the CA, make and test the backup, sign a device, renew, block, restore, replace the CA, and what to do if the key leaks or a person leaves.

## Files to create or change

| File | Change |
|---|---|
| `docs/certificate-authority.md` (new) | The procedure |
| `infrastructure/README.md`, `firmware/bench/README.md` | A link to it |
| `docs/stories/S-193-device-to-queue.md` | "Out of scope" points here |
| `PROJECT-STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, `docs/stories/README.md` | This story |

## Interfaces touched

None.

## Acceptance criteria

1. The document covers every section named under Design.
2. Every OpenSSL command was run with throwaway keys outside the repository. The steps in AWS cannot be tried without an account, and are marked so.
3. A device certificate made this way passes `openssl verify`, has the subject `CN=<device ID>` and lasts 5 years.
4. The restored CA signs a device that the original CA's certificate accepts.
5. The document names roles and placeholders only: no person, place, key, certificate, account number or real device ID.
6. `python scripts/check_links.py` passes.

## Test plan

- **By hand:** the whole procedure once from start to end with a throwaway CA, including the restore and one renewal. The wrong cases too: wrong passphrase, a request for another device, a CA with too little time left.
- **Bench:** not needed. The board was already loaded with certificates of this kind (S-166, S-177).
- **Not testable now:** registering the CA and the first connection. They belong to the first deployment.

## Out of scope

- Making the real CA. Only the tech lead does that.
- The firmware signing key and the debug lock (ADR-0005 decisions 4 and 8). A locked unit cannot take a new certificate through the debug port, so the story for the lock must say how such a unit is renewed.
- The reminder in the dashboard before a certificate ends (ADR-0005 decision 7).
- Code changes.

## Open questions

All five recommendations were approved by the tech lead on 31 Dec 2026.

1. **How long is the CA valid?** Recommended: **20 years, and it is replaced after 10.** Device certificates last 5 years, so the old CA still covers everything it signed. A shorter life means changing the CA sooner; a longer one leaves an old key valid for longer.
2. **Where are the key and its backup?** Recommended: **two encrypted USB sticks, locked away in two different buildings,** and the passphrase in a sealed envelope apart from the backup. A hardware token is stronger, because its key cannot be copied, but it costs money and needs a second token as the backup.
3. **On which computer is the key used?** Recommended: **a PC started from an Ubuntu USB stick with the network off.** It forgets everything when it is switched off. The other way is the daily Windows PC with its network off; that is quicker, but the PC goes online again later.
4. **Who holds the second access?** Recommended: **the QA owner,** who keeps the sealed envelope and knows where the backup stick is and how to get it. The electrical engineer is the other choice, with the advantage of working with the boards already. Opening the envelope is always written down.
5. **Separate CAs for test and live?** Recommended: **yes,** as S-191 lists it, each with its own stick and passphrase. A leaked test key then cannot reach live. The test CA needs no backup: if it is lost, a new one is made and the test devices are signed again.

## Results

On 31 Dec 2026, on Ubuntu 22.04 with OpenSSL 3.0.2, with throwaway keys outside the repository. A script took the commands out of the document and ran them in order in a terminal, typing the passphrases.

- **From start to end:** CA made, backup compared, device signed, signed again for a renewal, CA restored from the backup, passphrase changed. All as the document says.
- **Device certificate:** passes `openssl verify`, subject exactly `CN=<device ID>`, 5 years, for client use only. The renewed one has the same key and another serial number.
- **Restore:** a device signed with the restored CA passes against the original CA's certificate.
- **Refused as it should be:** the old passphrase after a change, a request for another device, a damaged request, a CA with 4 years left, a key that does not fit the certificate.
- **No unencrypted key** was on any stick at the end.
- **One mistake found and fixed:** the first version of the check "key and certificate belong together" showed the passphrase on the screen while it was typed.
- **OpenSSL 3.5.6:** making the CA and its checks work there too.

**Not tried:** starting a PC from the Ubuntu stick, its network and clock commands, the encrypted sticks, and every step in AWS. Making the test CA is the rehearsal for the first three.

## PR checklist notes

Branch `feature/S-195-own-ca-procedure`, title `docs(docs): add the procedure for our own certificate authority (S-195)`, `Closes` the issue once it exists. No `safety` label. No merge and no auto-merge by the agent.

## Sources

Read on 31 Dec 2026, AWS IoT Core Developer Guide:

1. [CA certificates](https://docs.aws.amazon.com/iot/latest/developerguide/manage-your-CA-certs.html)
2. [Client certificates](https://docs.aws.amazon.com/iot/latest/developerguide/x509-client-certs.html)
3. [First connection](https://docs.aws.amazon.com/iot/latest/developerguide/jit-provisioning.html)
