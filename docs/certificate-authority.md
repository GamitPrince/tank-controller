# Our own certificate authority

How to make Tank-AI's certificate authority (CA), sign a device with it, renew and block a device, and restore the CA from its backup (ADR-0005 decision 3, [S-195](stories/S-195-own-ca-procedure.md)). It is written so that the second person can do it without the tech lead.

**The key of the CA lets a stranger add devices of their own to our cloud.** So it is only ever used on a computer without a network. This repository is public: no key, certificate, passphrase, real device ID, name or place belongs in it.

For the bench there is a throwaway CA instead, `provision_device.py dev-ca`. Never use that one for a site.

## Who and what

| Who | Has |
|---|---|
| **Tech lead** | The CA stick, and the passphrase. Makes the CA and signs the devices |
| **Second person:** the QA owner | The sealed envelope with the passphrase. Knows where the backup stick is and can get it alone |

| Thing | Where |
|---|---|
| **CA stick** | Locked away in the first building |
| **Backup stick** | Locked away in another building |
| **Envelope** | With the second person, never together with the backup stick |
| **Transfer stick** | An ordinary stick for requests and certificates. Never holds a key |
| **Private record** | Outside this repository, both people can read it: where the sticks are, the CA's fingerprint, a copy of the device list, and each time the envelope was opened |

There are two CAs, one for test and one for live. The steps show live. For test, write `ca-test-1` and `test` instead, and use a stick and a passphrase of its own. The test CA needs no backup and no envelope: if it is lost, make a new one and sign the test devices again.

The CA is valid for 20 years and is replaced after 10. Devices get 5 years, so it always outlasts them.

## 1. Prepare the sticks

Once, on any PC. You need four USB sticks.

1. Make a stick that starts Ubuntu Desktop (the current LTS version), with [Ubuntu's guide](https://ubuntu.com/desktop/docs/en/latest/how-to/create-a-bootable-usb-stick/). [Check the download](https://ubuntu.com/tutorials/how-to-verify-ubuntu) first.
2. Format the transfer stick with FAT and the name `TRANSFER`. Put two files on it: `firmware/scripts/provision_device.py` from `develop`, and Amazon Root CA 3 from [Amazon's page](https://www.amazontrust.com/repository/), saved as `AmazonRootCA3.pem`. Write down the SHA-256 fingerprint that the page shows for it.

## 2. Start an offline session

Every time the CA key is used, for each of the sections below that says so.

1. Shut the PC down. Unplug the network cable.
2. Start it from the Ubuntu stick and choose "Try Ubuntu". Do not install it, and do not join a Wi-Fi. If Windows later asks for its BitLocker recovery key, that is because the PC started from a stick, so have that key ready.
3. Open a terminal and switch the network off. The second command must answer `disabled`:

   ```sh
   nmcli networking off
   nmcli networking
   ```

4. **Check the clock against a watch.** It shows UTC. A certificate signed with a clock that is ahead does not work until that time has come.

   ```sh
   date -u
   ```

   If it is wrong, set it, with the right UTC time in place of the example:

   ```sh
   sudo date -u -s "2027-01-31 09:30:00"
   ```

5. Plug in the CA stick and the transfer stick and open both in the Files app. The CA stick asks for the passphrase. (Section 3 makes the CA stick; the first time, do its step 1 now.)
6. Set the names that all commands below use, in this same terminal:

   ```bash
   CA_STICK=/media/$USER/TANKAI-CA
   TRANSFER=/media/$USER/TRANSFER
   NAME=ca-live-1
   umask 077
   cd "$CA_STICK"
   ```

If a stick says "Permission denied", it was made in another session. Take it over with `sudo chown -R "$USER" "$CA_STICK"`.

**To end the session,** close the terminal, eject the sticks in the Files app, and shut the PC down. It forgets everything.

## 3. Make the CA

Once per environment, in an offline session.

1. Make the passphrase, 32 characters that nobody can guess. Write it on paper twice, by hand. Never type it into a file or a message.

   ```bash
   openssl rand -hex 16
   ```

   Then open the app "Disks", choose the CA stick and format its partition: name `TANKAI-CA`, type "Ext4", "Password protected volume (LUKS)", with this passphrase. **This erases the stick, so check twice that it is the right one.** Then do step 6 of section 2.

2. Make the key. It asks for the passphrase twice. The key is never written down unencrypted.

   ```bash
   set -o pipefail
   openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 | openssl pkcs8 -topk8 -scrypt -out "$NAME.key"
   ```

3. Make the certificate, valid for 20 years. For test, write `test` in the name.

   ```bash
   openssl req -x509 -new -key "$NAME.key" -sha256 -days 7305 \
     -subj "/CN=Tank-AI device CA live 1" \
     -addext "basicConstraints=critical,CA:TRUE,pathlen:0" \
     -addext "keyUsage=critical,keyCertSign,cRLSign" \
     -out "$NAME.crt"
   ```

4. Check it. You must see the right name, an end 20 years from now, `CA:TRUE, pathlen:0` once, and `Certificate Sign, CRL Sign`.

   ```bash
   openssl x509 -in "$NAME.crt" -noout -subject -dates -ext basicConstraints,keyUsage
   ```

5. Check that key and certificate belong together. It must say `match`.

   ```bash
   openssl pkey -in "$NAME.key" -pubout | cmp - <(openssl x509 -in "$NAME.crt" -pubkey -noout) && echo match
   ```

6. Put the tools for signing on the stick and start the device list. Compare the fingerprint with the one from section 1.

   ```bash
   cp "$TRANSFER/provision_device.py" "$TRANSFER/AmazonRootCA3.pem" .
   openssl x509 -in AmazonRootCA3.pem -noout -subject -fingerprint -sha256
   echo "device_id,serial,signed,ends,state" > devices.csv
   ```

7. Copy the certificate, **never the key**, to the transfer stick, and write its fingerprint into the private record.

   ```bash
   cp "$NAME.crt" "$TRANSFER/"
   openssl x509 -in "$NAME.crt" -noout -fingerprint -sha256
   ```

8. For live, do section 4 now, before anything is signed.

The text of the certificate goes into the settings file for Terraform ([infrastructure/README.md](../infrastructure/README.md), "Set up an environment"). Compare the fingerprint there once more.

## 4. Make the backup and test it

Live only, in the same session as section 3.

1. In "Disks", format the backup stick like the CA stick, with the name `TANKAI-BACKUP` and the same passphrase.
2. Copy everything and compare. It must say `same`.

   ```bash
   BACKUP=/media/$USER/TANKAI-BACKUP
   cp "$NAME.key" "$NAME.crt" devices.csv provision_device.py AmazonRootCA3.pem "$BACKUP/"
   sync
   for f in "$NAME.key" "$NAME.crt" devices.csv provision_device.py AmazonRootCA3.pem; do cmp "$f" "$BACKUP/$f" || break; done && echo same
   ```

3. End the session. Seal one paper with the passphrase in an envelope, sign across the flap, and give it to the second person. The tech lead keeps the other paper, apart from both sticks.
4. **Test it.** The second person does section 8, steps 1 to 3, with the envelope and the backup stick, while the tech lead only watches. Then use a new envelope.
5. Take the backup stick to the other building and note it in the private record.

**Once a year** the second person repeats step 4.

## 5. Sign a device

1. **Get the request from the board.** Load an image built with `-DCONFIG_TANK_PROVISIONING_CSR=y`. The console shows the device ID and the request. Save the request, from `BEGIN` to `END`, as `<device ID>.csr` on the transfer stick, and keep a copy for the renewal. Take it straight from the board on your bench, never from a message: the CA cannot tell whose board a request comes from.
2. Start an offline session.
3. Set the device ID as you read it from the board, 32 characters:

   ```bash
   ID=0123456789abcdef0123456789abcdef
   ```

4. Check that the CA outlasts the device. It must say `Certificate will not expire`. If not, or if the CA is more than 10 years old, do section 9 first.

   ```bash
   openssl x509 -in "$NAME.crt" -noout -checkend $((5 * 365 * 24 * 3600))
   ```

5. Sign. It asks for the passphrase. The tool refuses a request that is damaged or for another device ID. The certificate's subject is exactly `CN=<device ID>`, because AWS takes the device's name from it.

   ```bash
   OUT="$TRANSFER/$ID-$(date -u +%F)"
   python3 provision_device.py pack --csr "$TRANSFER/$ID.csr" --device-id "$ID" \
     --ca-cert "$NAME.crt" --ca-key "$NAME.key" --broker-ca AmazonRootCA3.pem --out "$OUT"
   ```

6. Check the result. It must say `OK` and show the device ID and an end in 5 years.

   ```bash
   openssl verify -CAfile "$NAME.crt" "$OUT/device.crt"
   openssl x509 -in "$OUT/device.crt" -noout -subject -dates
   ```

7. Add it to the device list, and take a copy of the list along for the private record.

   ```bash
   SERIAL=$(openssl x509 -in "$OUT/device.crt" -noout -serial | cut -d= -f2)
   ENDS=$(date -u -d "$(openssl x509 -in "$OUT/device.crt" -noout -enddate | cut -d= -f2)" +%F)
   echo "$ID,$SERIAL,$(date -u +%F),$ENDS,signed" >> devices.csv
   tail -n 1 devices.csv
   cp devices.csv "$TRANSFER/"
   ```

8. End the session. Load `certs.hex` onto the board with the debug probe, on USB power and **without a full chip erase**, which would delete the board's key ([S-166](stories/S-166-frdm-certificates.md), test plan). Load the normal image. The console shows `device certificates usable`, then `connected to the broker`. The very first attempt may be refused; the board tries again by itself.

Then empty the transfer stick. Keep each `device.crt` with the private record: section 7 can need it.

## 6. Renew a device

Every device needs a new certificate before its 5 years end, or it goes silent. Do it at least 3 months before. This shows the list with the earliest end first:

```bash
sort -t, -k4 devices.csv
```

1. Sign the board's kept request again, as in section 5. The board keeps its key. If the request is lost, load the image from section 5 step 1 again; it shows a new request for the same key.
2. Load the new `certs.hex` and wait for `connected to the broker`. While the board is without a connection it keeps its records, and it sends them afterwards.
3. Only then block the **old** certificate, as in section 7. The board appears in AWS under the same name with two certificates; the old one is the one that ends sooner.
4. In the device list, change the state of the old line to `replaced`.

**A site unit with a locked debug port cannot be renewed this way.** The story for that lock has to say how (ADR-0005 decision 8).

## 7. Block a device

When a board is stolen, lost, sold or taken out of service. It needs the AWS login, not the CA key.

1. In AWS IoT Core, for the right account and region, open "Security" and "Certificates", or the thing with the device ID and its certificates. Choose the certificate, then "Actions" and "Deactivate". AWS cuts its connection within a few minutes.
2. **Never delete it.** The device would register itself again at its next attempt. "Revoke" also blocks it, but can never be undone.
3. If the device has never connected, AWS does not know its certificate yet and there is nothing to deactivate. Register it by hand; without `--set-as-active` it stays inactive:

   ```sh
   aws iot register-certificate --certificate-pem file://device.crt --ca-certificate-pem file://ca-live-1.crt
   ```

4. Set its state to `blocked` in the private record's list, and on the CA stick at the next session.
5. **Never sign the old request again.** If the board comes back, first give it a new key ([firmware/bench/README.md](../firmware/bench/README.md), section 9), then sign the new request.

## 8. Restore from the backup

When the CA stick is lost or broken, or the tech lead is not there. The second person can do all of it.

1. Write into the private record who opens the envelope, when and why. Get the backup stick.
2. Start an offline session with the backup stick in place of the CA stick. In step 6 write:

   ```bash
   CA_STICK=/media/$USER/TANKAI-BACKUP
   TRANSFER=/media/$USER/TRANSFER
   NAME=ca-live-1
   umask 077
   cd "$CA_STICK"
   ```

3. Check that the key opens and belongs to the certificate, as in section 3 step 5: `match`. Compare the fingerprint with the private record, as in section 3 step 7. **For the yearly test, stop here.**
4. Copy the newest device list from the private record over the one on the backup stick.
5. Make a new stick in place of the lost one: format it as in section 3 step 1 with the same passphrase, and copy the files as in section 4 step 2, with the new stick's name as `BACKUP`.
6. Now devices can be signed as in section 5. Afterwards the backup stick goes back to its place, and the passphrase into a new envelope.

If a stick was **stolen or lost**, its passphrase still protects the key. If the passphrase may be known too, do section 10.

**If both sticks or every copy of the passphrase are gone,** the devices go on working, but nobody can sign any more. Make a new CA (section 9) and sign every device again before its certificate ends.

## 9. Replace the CA after 10 years

1. Make a new one as in sections 3 and 4, with the next number: `ca-live-2`, and `live 2` in its name. **Always with a new key and a new name:** AWS reports a conflict if two registered CAs share both.
2. Register its certificate in AWS **next to** the old one. The Terraform files know only one CA so far, and changing the setting would remove the old one, so this needs a small change to them first.
3. Sign new and renewed devices with the new CA only. The board does not have to know our CA, so nothing else changes on it.
4. When the last certificate of the old CA has ended or been replaced, at most 5 years later, set the old CA to inactive in AWS and destroy its sticks and its envelope.

## 10. If the key has leaked, or may have

For example a stolen stick together with its passphrase, or a session on a PC with a network.

1. **At once:** in AWS IoT Core, under "Security" and "Certificate authorities", set the CA to inactive. No new device can register any more. Those already registered go on working, a stranger's too.
2. List everything that the CA has registered, and compare it with the device list. **Compare the certificates, not only the names:** a stranger can sign a second certificate for one of our device IDs. Deactivate every one that is not ours. `<CA ID>` is shown with the CA in AWS.

   ```sh
   aws iot list-certificates-by-ca --ca-certificate-id <CA ID>
   ```

3. Look in the database for data of unknown devices, and for data that a device of ours cannot have sent.
4. Make a new CA with a new passphrase, as in section 9 step 1, and register it in place of the old one.
5. Sign every device again with it, load it, and deactivate its old certificate, as in section 6.
6. Destroy the old sticks and envelopes, and write down what happened.

## 11. If one of the two people leaves

1. Name a new person for the role first, and take back the stick, the envelope or the paper.
2. In an offline session, give the key a new passphrase (`openssl rand -hex 16`). The first question is the old one, the next two are the new one:

   ```bash
   openssl pkcs8 -topk8 -scrypt -in "$NAME.key" -out "$NAME.new" && mv "$NAME.new" "$NAME.key"
   ```

3. Check it with section 3 step 5. Then change the passphrase of the stick itself in "Disks", and make the backup again as in section 4, with a new envelope.
4. Do the same on the test CA's stick.

An old copy of the key still opens with the old passphrase. If you cannot be sure that the person kept none, treat it as a leak: section 10.

## What was tried

On 31 Dec 2026, with throwaway keys. The results are in [S-195](stories/S-195-own-ca-procedure.md).

- **Tried:** every block of OpenSSL and `provision_device.py` commands, in the order above, on Ubuntu.
- **Not tried yet:** starting the PC from the Ubuntu stick, its network and clock commands, and the encrypted sticks. Do the whole procedure for the test CA first; that is the rehearsal for live.
- **Not possible without an account:** every step in AWS. They follow the AWS documentation. Deactivating a certificate was done on the bench (S-177).
