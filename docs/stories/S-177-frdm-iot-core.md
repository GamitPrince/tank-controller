# S-177: Send the FRDM's records to AWS IoT Core

**Story ID:** S-177
**GitHub issue:** #377 (labels `story`, `firmware`)
**Status:** approved by the tech lead on 28 Dec 2026, with Sydney as the region. The bench run is done (28 and 29 Dec 2026).
**Component:** firmware (title scope `firmware`)
**Phase check:** Phase 1. The FRDM sends the records it already makes, outbound only, and never subscribes. No control, no actuation, no new signal. Nothing under `firmware/src/safety/` is touched.
**Review flags:** one approval from a collaborator other than the author. No `safety` label. `interfaces/` is not changed. **The tech lead does every step in AWS.**

---

## Goal

The real FRDM sends its flash log to AWS IoT Core over its own Ethernet port, with its own key. Every record arrives and decodes, strangers are refused, and an outage loses nothing. This is gate 2 of ADR-0007, the free early cloud test.

---

## Short answers

| Question | Answer |
|---|---|
| Can the board check AWS's certificate? | Yes, with **Amazon Root CA 3** in place of our development CA. Tried on the PC with the board's TLS code and settings |
| What must change on the board? | The certificate file (the key stays), the broker address, and one build setting |
| How does AWS accept the board? | Register its **single certificate** for this test. Register **our real CA** for production |
| Do our messages fit AWS's rules? | Yes, with that one build setting |
| What does it cost? | About 0.17 US dollars at list price. Free credits should cover it, if the account still has some |

---

## Findings

AWS pages were read on 28 Dec 2026. Links are at the end.

### 1. AWS's certificate

An IoT Core endpoint has two certificate chains and picks one by the cipher the client offers [1]. The public IoT endpoints of Sydney and Mumbai were asked on port 8883:

| Client offers | Chain | Root | Size |
|---|---|---|---|
| ECDSA, as the FRDM does | P-256 and SHA-256 throughout, 2 certificates | Amazon Root CA 3 | 1.9 KB |
| RSA, as the ESP32 did | RSA 2048, 3 certificates | Amazon Root CA 1 | 3.9 KB |

This explains S-156: the ESP32 needed Root CA 1 because its connection used RSA. **For the FRDM it is the other way round.** It cannot read Root CA 1.

A throwaway program then ran on the PC with Zephyr 4.5.0's TLS code and the TLS settings of the board's `.conf` file:

| Trusted certificate | Result |
|---|---|
| Amazon Root CA 3, Mumbai and Sydney | Connection made |
| Our development CA, as on the board today | Refused, `-0x2700` |
| Amazon Root CA 1 | Cannot be read, `-0x2100` |
| Amazon Root CA 3, but another host name | Refused, `-0x2700` |

It used the software crypto of the PC, not the chip's, and port 443, where no client certificate is needed. The board itself still has to show it.

What this means for the board:

| Part | Change |
|---|---|
| Provisioning | None in the script. `provision_device.py pack` already takes the broker's CA on its own (`--broker-ca`) |
| Certificate storage | None in the format. The file is written again with Root CA 3 (442 bytes) in place of the development CA. The board holds one such certificate, so it trusts AWS **or** the test broker, not both |
| Cipher and TLS settings | None. TLS 1.2 with `ECDHE-ECDSA-AES128-GCM-SHA256` is in AWS's default policy [2], and the chain fits the 4 KB limit |
| Firmware | One setting, see finding 3 |

Root CA 3 is valid until 2040.

### 2. How AWS accepts the board's certificate

AWS accepts a certificate from a CA it does not know, if that certificate itself is registered [3]. P-256 with SHA-256 is supported [4].

| | Register the single certificate | Register our own CA |
|---|---|---|
| Work for each device | One upload in the console | None by hand, if AWS registers devices at their first connection |
| What AWS trusts | Exactly this certificate | The CA. A device certificate still has to be registered, by hand or at its first connection |
| CA key needed | No | No, in the "multi-account" mode AWS recommends [5] |
| If the CA key leaks | No effect on AWS | With automatic registration, a stranger's certificate can get registered |
| Fits ADR-0005 decision 3 (own offline CA, trusted by the broker) | The CA still signs, but the broker does not know it | Yes, as written |

**For this test: the single certificate.** The key of our development CA lies unencrypted in a temporary folder, so no cloud account should trust that CA.

**For production: our real CA**, with its key offline, in multi-account mode. That needs its own story: the CA has to be made first, and automatic registration also needs a rule that activates each device.

Both ways need the host name in the TLS connection (SNI) [2]. The FRDM sends it.

Switching a certificate to "inactive" is AWS's form of the block list in ADR-0005 decision 7. It can be undone, "revoke" cannot. AWS then disconnects the device "within a few minutes" [6].

### 3. Our messages and AWS's limits

| Point | FRDM | AWS [7] | Fits |
|---|---|---|---|
| Client ID | Device ID, 32 characters | At most 128 bytes, one connection for each | Yes |
| Topic | `tank/{device_id}/records`, 45 characters, 2 slashes | At most 256 bytes and 7 slashes | Yes |
| Message size | 534 to 2,681 bytes in 59,061 recorded messages | At most 128 KB, charged in steps of 5 KB | Yes, one step each |
| Delivery | QoS 1, one message at a time | QoS 0 and 1, at most 100 unconfirmed | Yes |
| Rate | 1 message in 5 s; in a backlog one for each round trip | At most 100 a second for a connection | Yes. One round trip takes about 25 ms to Mumbai and 180 ms to Sydney |
| Keep-alive | 60 s. The board sends no ping, but a message every 5 s | 30 to 1200 s | Yes |
| Host name (SNI) | Sent | Needed for certificates registered without a CA | Yes |
| Port | 8883 | 8883 | Yes, if the network lets it out |
| **Session** | **Persistent**: Zephyr's default, never chosen by us | "You must specify a persistent connection in your IAM policy if you want to have one" [8] | **Change** |

**The one firmware change:** `CONFIG_MQTT_CLEAN_SESSION=y`. A persistent session keeps subscriptions and waiting messages for a device. The FRDM has neither. Without the change AWS may refuse the connection, and the ESP32 test does not tell us, because it used other software.

The smallest policy for the board. It allows no subscribing and no receiving:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "iot:Connect",
      "Resource": "arn:aws:iot:REGION:ACCOUNT:client/DEVICE_ID"
    },
    {
      "Effect": "Allow",
      "Action": "iot:Publish",
      "Resource": "arn:aws:iot:REGION:ACCOUNT:topic/tank/DEVICE_ID/records"
    }
  ]
}
```

In production one policy can serve all devices, with `${iot:Certificate.Subject.CommonName}` in place of `DEVICE_ID`: the common name of our certificates is the device ID.

### 4. Seeing the result

A second client on the PC, with its own certificate, reads the board's topic from AWS with `mosquitto_sub`, as at the bench broker. What it saves is decoded with `decode_message` of `backend/tankapi/records.py` and checked for missing records by boot ID and sequence number. The reader shares nothing with the board but the topic. Its policy, which allows no publishing:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "iot:Connect",
      "Resource": "arn:aws:iot:REGION:ACCOUNT:client/bench-reader",
      "Condition": {
        "ForAllValues:StringEquals": { "iot:ConnectAttributes": ["PersistentConnect"] }
      }
    },
    {
      "Effect": "Allow",
      "Action": "iot:Subscribe",
      "Resource": "arn:aws:iot:REGION:ACCOUNT:topicfilter/tank/DEVICE_ID/records"
    },
    {
      "Effect": "Allow",
      "Action": "iot:Receive",
      "Resource": "arn:aws:iot:REGION:ACCOUNT:topic/tank/DEVICE_ID/records"
    }
  ]
}
```

The reader uses a persistent session on purpose: AWS keeps its messages for up to an hour if the PC drops out [7].

**AWS does not promise to deliver messages in order** [8]. The board sends one message at a time, oldest first, and waits for each confirmation. If the reader sees two messages swapped, that is counted and looked into, and is not by itself a fault of the board. No record may be missing.

The queue and the backend's consumer (S-114) are not used. They would add AWS resources that this test does not need.

### 5. Cost

List prices from AWS's price list of 3 Oct 2026. Counted for three days without a break, plus a full day of backlog: about 70,000 messages in and the same number out to the reader.

| | Mumbai | Sydney |
|---|---|---|
| One million messages | $1.05 | $1.20 |
| One million connection minutes | $0.092 | $0.096 |
| **The whole test** | **about $0.15** | **about $0.17** |

If the contacts change all the time, the board sends up to five times as many messages. That is still below 1 dollar.

- Accounts opened since 15 July 2025 get up to 200 dollars in credits, which IoT Core can use [9]. The older offer of 500,000 free messages a month is for older accounts.
- On AWS's **free plan** nothing can be charged. That plan ends after 6 months or when the credits are used up, and **the account then closes** unless it is upgraded [10]. The tech lead checks the plan and its end date first (step 1).
- A budget alert costs nothing.

**Not used, because it can cost extra:** CloudWatch logs, rules, queues, storage.

---

## Decisions already made

| Decision | Source |
|---|---|
| IoT Core is the broker. MQTT over TLS, QoS 1, a certificate for each device, outbound only | ADR-0004 decision 7, ADR-0007 decision 3 |
| The key is made on the board and never leaves it. The FRDM is the only identity | ADR-0005 decision 1, amended 23 Dec 2026 |
| Our own offline CA signs the device certificates | ADR-0005 decision 3 |
| Each device publishes only to its own topic | ADR-0005 rule 10 |
| In an outage the records wait in the flash log and go out oldest first | ADR-0004, amended 23 Dec 2026 |
| Free allowances and credits only, with a billing alert, non-production | ADR-0007, amended 26 Nov 2026 |

## Decisions made in this story (approved by the tech lead, 28 Dec 2026)

1. **Register the single certificate**, not the development CA (finding 2).
2. **Region: Sydney (`ap-southeast-2`)**, chosen by the tech lead over Mumbai (`ap-south-1`), which was proposed. The ESP32 test used Sydney too. Production is still planned in Mumbai: certificates and policies belong to one region, so they are registered again there, and the backlog speed measured here will be lower than Mumbai's.
3. **The board keeps its key.** Its existing request is signed again for the new certificate file. Nothing but the certificate partition and the firmware is written.
4. **The way back is ready first.** The certificate file and image now on the board are kept outside the repository. Loading both again brings back the test broker.
5. **Clean session**, set in the board's `.conf` file (finding 3).
6. The endpoint name is given on the build command line, never committed.

---

## Files to create or change

| Path | Change |
|---|---|
| `firmware/app/boards/frdm_mcxn947_mcxn947_cpu0.conf` | `CONFIG_MQTT_CLEAN_SESSION=y` |
| `firmware/bench/README.md` | New section: testing against AWS IoT Core |
| `docs/stories/S-177-frdm-iot-core.md` | This spec, then the bench results |
| `AGENTS.md`, `CHANGELOG.md`, `PROJECT-STATUS.md`, `docs/stories/README.md`, `docs/adr/ADR-0007-cloud-architecture.md` (status of gate 2) | Updated in the same PR, after S-176 is merged |

`.github/workflows/` is not changed.

## Interfaces touched

None. The message is the S-062 batch, unchanged.

---

## What the tech lead does in AWS

The agent never signs in and never sees the account. It prepares the files in a folder outside the repository: three certificates and three policies with the device ID filled in. Menu names may differ a little.

**Before the test**

1. **Billing.** Open "Billing and Cost Management". Note the plan (free or paid), the remaining credits and the end date. Under "Budgets", create a budget from the template "Zero spend budget" with your email address. Stop here if there are no credits left.
2. **Region.** Choose "Asia Pacific (Sydney)" at the top right. Check it before every step below.
3. **Policies.** Open "AWS IoT Core", then "Security" and "Policies". Create three policies and paste one prepared file into each. Put your own account number in place of `ACCOUNT`.

   | Policy | For |
   |---|---|
   | `tank-bench-frdm` | The board |
   | `tank-bench-reader` | The reading client on the PC |
   | `tank-bench-other` | A second test device, which may use only its own topic |

4. **Certificates.** Under "Security" and "Certificates", choose "Add certificate" and "Register certificates", then "CA is not registered with AWS IoT". Upload the certificates of the board and the reader, choose "Activate", and register them. **Never upload a file that ends in `.key`.** Not yet the third certificate.
5. **Attach.** Open each certificate and attach its own policy. Without one, AWS closes the connection (seen in S-147).
6. **Endpoint.** Copy the device data endpoint (`...-ats.iot.ap-southeast-2.amazonaws.com`) from the IoT Core settings into the file `endpoint.txt` in the prepared folder. It is not to go into an issue or a pull request.

**During the test, when asked**

7. Register and activate the third certificate, and attach `tank-bench-other`.
8. Set the board's certificate to **"Deactivate"**, and about 15 minutes later to "Activate". **Never "Revoke"**: that cannot be undone.
9. Unplug the board's network cable for 5 minutes, with a live window open.

**After the test**

10. Deactivate all three certificates, or leave the board's active if it is to stay on AWS.
11. Look at the bill and the credits after two days and pass on the total.

---

## Bench results

**Preparation, 28 Dec 2026** (part A of the test plan), with the clean session on:

- The board found its key, accepted its certificates and connected to the test broker of `firmware/bench/`.
- It sent the backlog of two days there: 148,823 records in 29,809 messages. All decoded, none missing, 220 sent twice, none out of order. No skipped scans and no scan or append errors.
- The image takes 481,028 B of flash and 149,472 B of RAM (45.6 %).

**AWS IoT Core, Sydney, 28 and 29 Dec 2026** (all parts):

| Test | Result |
|---|---|
| Wrong certificates (criterion 4) | No certificate, one from another CA, and ours before it was registered: none got an answer to its connection request. The registered reader connected at once |
| Wrong topic and wrong name (criterion 5) | The third certificate could publish on its own topic. On the FRDM's topic, AWS closed the connection at each of three tries. With the FRDM's client ID it did not get in. The reader saw none of it, and the FRDM stayed connected |
| Board that trusts only the development CA (criterion 3) | Refused AWS at every try, `TLS handshake error: -0x2700`, and sent nothing. The normal image shows only `no broker connection (-113)`, because its network log is off |
| Connecting (criterion 1) | Connected 5 s after the clock was set, with the same key and the new certificate file. Loading that file wrote one flash sector |
| Arriving and decoding (criterion 2) | The first 3,015 records all decoded on the board's own topic. None missing, none repeated, none swapped. They go on from the last record that the test broker got |
| Backlog (criterion 10) | About 15 records a second on average, 89 messages in the busiest 10 s. A full day of backlog would take about 1 h 45 min |
| Long run (criterion 8) | 15 h 43 min on one connection: 56,593 records in a row, none missing, none repeated, none swapped. No disconnection. The longest pause between two messages after the backlog was 6.3 s |
| Cable unplugged (criterion 6) | 6 min without the network. Sending started 4 s after the link came back. None missing, none repeated, none swapped |
| Certificate deactivated (criterion 6) | AWS disconnected the board about 4 min 40 s after the window asked for the step, and it stayed out for 5 min 45 s. Sending started by itself after "Activate". None missing, none repeated, none swapped |
| Reset while deactivated (criterion 7) | Out for 6 min 24 s, with a reset after 2 min 51 s. None missing on either side of the reset, none repeated, none swapped. The first 63 records after it carry no time, because the clock was not set yet (ADR-0004 decision 11) |
| Catching up | 25 to 29 s after each of the three |
| Scanning (criterion 9) | No skipped scans, no scan or append errors in any test |
| Memory (criterion 10) | RAM: 149,472 B of 320 KB, so 54.4 % stays free. TLS heap: 10,688 of 24,576 B ever touched, an upper limit read from the running board. Uplink stack: 4,212 of 8,192 B. Both since the last start, which includes one connection |
| Cost (criterion 11) | $0.03 of $100 in credits, as AWS estimated on 29 Dec 2026 and the tech lead read it. The estimate can lag by about a day |

**Seen:** at some starts the first clock request gets no answer, and the next one comes only 60 s later. The board sends nothing until then. It loses no records. In the long run about one clock request in five also got no answer (187 in 943 minutes). Each time a request within the next minutes worked, and the clock stayed set.

**Power loss, not planned:** the PC restarted after the tests, and the board was without power for 35 minutes. It started, connected and went on by itself. No record is missing within a boot, and 157 records came twice, which is allowed.

**Back on the test broker** (criterion 12), 29 Dec 2026: with the old certificate file and the test broker's address, the board found the same key, connected and went on with its backlog. AWS IoT Core is used again whenever a test needs it.

**One gap after the long run:** the reader on the PC was stopped and started again at 10:17 on 29 Dec. One message (5 records) is missing at that moment, and 50 records came out of order while AWS delivered what it had kept for the reader. The likely cause is the reader, which was stopped after confirming the message and before saving it. This is not proven, because the console recording was stopped at the same time.

---

## Acceptance criteria

1. **Connect:** the real FRDM connects to IoT Core with TLS and its own key, and reports `connected to the broker`.
2. **Arrive and decode:** its records reach the reader on the board's own topic. All of them decode with `backend/tankapi/records.py`, and the device ID in each record matches the topic.
3. **The board refuses a stranger:** while it still trusts only the development CA, it refuses AWS's certificate and sends nothing.
4. **AWS refuses a wrong certificate:** a client without a certificate, one from another CA, and one from our development CA that is not registered.
5. **AWS refuses a wrong topic and a wrong name:** a registered second device cannot publish on the FRDM's topic, and cannot connect with the FRDM's client ID. The reader sees nothing of it, and the FRDM stays connected.
6. **Outages:** the cable is unplugged for 5 minutes, and the certificate is deactivated for at least 5 minutes after AWS has disconnected the board. Each time, sending starts again by itself and no record is missing by boot ID and sequence number. Repeats and swapped messages are counted.
7. **Reset during an outage:** no logged record is lost.
8. **Long run:** at least 12 hours without a missing record. Every disconnection is recorded.
9. No skipped scans and no scan or append errors in any test.
10. Recorded: the speed of the backlog, RAM use, the most TLS heap and uplink stack used. At least 20 % of the RAM stays free.
11. Recorded: the cost and the credits used. Nothing was charged.
12. The board's key is unchanged, and the way back to the test broker was tried or is ready.
13. CI passes. No key, certificate, request, device ID, endpoint, account number or address is in the repository, the issue or the pull request.

---

## Bench test plan

The board is on USB power. All recordings stay outside the repository.

**A. Prepare (agent)**

1. Copy the certificate file and the image now on the board to a safe folder. Check that the kept request fits the board's key.
2. Sign the board's request again with `--broker-ca AmazonRootCA3.pem`. Check Root CA 3 against the fingerprint AWS publishes.
3. Build the image with the clean session. Run the firmware tests and the test broker once, to see that nothing else changed.

**B. AWS from the PC, without the board (after AWS steps 1 to 6)**

4. Start the reader. It must connect and stay connected.
5. Try to connect with no certificate, one from another CA, and the not yet registered one (criterion 4).
6. After AWS step 7, try the wrong topic and the wrong client ID (criterion 5). The one with the wrong topic is repeated while the board sends.

A policy change can take 6 to 8 minutes to work [11]. Wait 10 minutes before a test is judged.

**C. The board**

7. Load the new image but keep the old certificates. The board must refuse AWS with `-0x2700` and send nothing (criterion 3).
8. Load the new certificate file, only the certificate partition. The console must show `device key found`, `device certificates usable` and `connected to the broker`.
9. Let the stored backlog go out. Measure its speed, and check for missing records (criteria 1, 2 and 10).

**D. Outages, with the checks of S-169**

| S-169 | Here |
|---|---|
| Broker stopped for 5 minutes | We cannot stop AWS, so the board's certificate is deactivated (AWS step 8) |
| Cable unplugged for 5 minutes | The same |
| Reset while the broker was off | Reset while the certificate is inactive |

10. Run all three. After each one, wait until the backlog is through, and check the recording for missing, repeated and swapped records.
11. The reader must stay connected during all of them. It must also run before the board sends, because AWS keeps nothing for a reader it has never seen.

**E. Long run and end**

12. Let it run overnight, then check criteria 8 to 10.
13. The tech lead decides whether the board stays on AWS or goes back to the test broker.

**If the board cannot connect:** first check that the certificate is active and has its policy, then the region, then the client ID in the policy. The PC can test all three with the third certificate.

---

## Out of scope

- Registering a CA, automatic registration and the production policy. These need their own story, after the real CA exists.
- The rule, the queue and the consumer (S-114), Terraform (S-116), Tiger Cloud and any stored data in AWS.
- WebSocket or port 443, for sites that block 8883.
- Trusting more than one root certificate, or renewing it in the field.
- Signed boot and the debug lock. Both are still required before a unit goes to a site.
- The real AD4111. The level signals stay `fault`.

---

## Open questions

1. `[Confirm]` Is outgoing port 8883 open for the board on the bench network? It was open from the PC on 28 Dec 2026. The first connection will show it.

Answered by the approval of 28 Dec 2026: the region is Sydney, the FRDM takes the ESP32's place as the test device of ADR-0007 under the same limits, and the board's certificate file may be replaced while its key stays.

---

## PR checklist notes

- Title: `feat(firmware): send the records to AWS IoT Core (S-177)`
- Branch: `feature/S-177-frdm-iot-core` from `develop`. The PR waits for S-176, which edits the same documents.
- Tests: the bench results are recorded here. The setting has no unit test, because the transport is proven on the bench only (S-164).
- Safety box: no safety function is touched. Interfaces box: `interfaces/` is not changed.

---

## Sources

AWS IoT Core Developer Guide unless named otherwise, read on 28 Dec 2026.

1. [Server authentication](https://docs.aws.amazon.com/iot/latest/developerguide/server-authentication.html)
2. [Transport security](https://docs.aws.amazon.com/iot/latest/developerguide/transport-security.html)
3. [Register a client certificate manually](https://docs.aws.amazon.com/iot/latest/developerguide/manual-cert-registration.html)
4. [X.509 client certificates](https://docs.aws.amazon.com/iot/latest/developerguide/x509-client-certs.html)
5. [Manage your CA certificates](https://docs.aws.amazon.com/iot/latest/developerguide/manage-your-CA-certs.html) and [automatic registration](https://docs.aws.amazon.com/iot/latest/developerguide/auto-register-device-cert.html)
6. [UpdateCertificate](https://docs.aws.amazon.com/iot/latest/apireference/API_UpdateCertificate.html), API Reference
7. [Endpoints and quotas](https://docs.aws.amazon.com/general/latest/gr/iot-core.html), AWS General Reference
8. [MQTT](https://docs.aws.amazon.com/iot/latest/developerguide/mqtt.html) and [connect policy examples](https://docs.aws.amazon.com/iot/latest/developerguide/connect-policy.html)
9. [IoT Core pricing](https://aws.amazon.com/iot-core/pricing/)
10. [Choosing a plan](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html), Billing User Guide
11. [AWS IoT Core policies](https://docs.aws.amazon.com/iot/latest/developerguide/iot-policies.html)
