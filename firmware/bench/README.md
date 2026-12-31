# FRDM bench tests (S-164, S-169, S-170, S-171, S-172, S-173, S-174, S-175, S-177)

How to test the FRDM's connection against Mosquitto on a PC, its contact inputs (section 6), its PT100s (section 7), its network at startup (section 8), its device key (section 9), its 4-20 mA inputs (section 10), and its connection to AWS IoT Core (section 11). For the bench only: a site uses its own broker and certificates ([docs/certificate-authority.md](../../docs/certificate-authority.md)), and units with signed boot and a locked debug port.

Keep the certificates, the keys, the board's request and every address **outside the repository**.

## 1. Set up the PC once

As an administrator, in PowerShell:

```powershell
winget install --id EclipseFoundation.Mosquitto
New-NetFirewallRule -DisplayName "Tank-AI bench broker" -Direction Inbound -Protocol TCP -LocalPort 8883 -Profile Private -RemoteAddress LocalSubnet -Action Allow
```

The PC and the board must be on the same network, and that network must be set to "Private" in Windows. The installer also adds a service with its own settings; this test does not use it.

## 2. Make the certificates

The board needs its certificates first: see `provision_device.py` (S-166). Use the same development CA here (`dev-ca.crt`, `dev-ca.key`), and only P-256 keys, because the FRDM reads no others.

In Git Bash, in a folder outside the repository, with the PC's own address as `ADDRESS`:

```bash
sign() { # name, common name, server or client, alternative name
  openssl ecparam -name prime256v1 -genkey -noout -out $1.key
  MSYS_NO_PATHCONV=1 openssl req -new -key $1.key -subj "/CN=$2" -out $1.csr
  printf "extendedKeyUsage=$3Auth\n${4:+subjectAltName=$4\n}" > $1.ext
  openssl x509 -req -in $1.csr -CA dev-ca.crt -CAkey dev-ca.key -days 90 -sha256 -extfile $1.ext -out $1.crt
}
cp dev-ca.crt ca.crt
sign broker bench-broker server IP:ADDRESS
sign reader bench-reader client
```

The board accepts the broker only if the alternative name is the address it was built with.

## 3. Run it

Copy `mosquitto.conf` and `acl.txt` into that folder and start the broker there:

```bash
"/c/Program Files/mosquitto/mosquitto.exe" -c mosquitto.conf -v
```

Build the board's image with the address on the command line, never in a file: `-DCONFIG_TANK_MQTT_BROKER_HOST=\"ADDRESS\"`.

Read what arrives in a second window. The option `-F "%t %x"` writes the topic and the message in hex:

```bash
"/c/Program Files/mosquitto/mosquitto_sub.exe" -h ADDRESS -p 8883 --cafile ca.crt --cert reader.crt --key reader.key -q 1 -t "tank/#" -F "%t %x"
```

## 4. What must be refused

| Try | Expected |
|---|---|
| A client without a certificate, or with one from another CA | The broker ends the connection |
| A client that publishes on another device's topic | The broker logs `Denied PUBLISH`, and the reader sees nothing |
| A broker certificate from another CA, expired, or for another address | The board logs `TLS handshake error: -0x2700` and sends nothing |

The board checks the dates only once its clock is set, so it does not connect before that.

## 5. Outages (S-169)

Save what the reader prints, then:

1. Stop the broker for 5 minutes and start it again.
2. Unplug the board's Ethernet cable for 5 minutes and plug it in again.
3. Stop the broker, reset the board, and start the broker.

Each time the board must connect again by itself. Decode the saved messages (`backend/tankapi/records.py`) and check that no sequence number is missing within a boot ID. Repeats are allowed after a reset. Start the reader with `-i bench-check -c` and before the board sends, or the broker accepts messages that nobody saves. Let only one reader with that name run. A second one, for example left over from an earlier test, takes over the connection and swallows messages.

## 6. Contacts (S-170, S-171)

Checks that the board reads its contact pins, with a ground wire in place of the optocoupler board. It does not replace the EE's 24 V test. The pins are in the overlay, `firmware/app/boards/frdm_mcxn947_mcxn947_cpu0.overlay`.

1. Unplug the USB cable, the 24 V supply and the optocoupler board.
2. Take the ground wire from the GND next to D13. The other GND pins are beside 5 V, which can damage an input.
3. Start the board with every contact pin open. Within 6 seconds the console shows `contact 3001 is 1`, and the same for 3002 and 3011 to 3016 (alarm). It shows `is 0` for 3021 to 3027 (not running).
4. Hold the ground wire on one contact pin. An alarm contact goes to 0 after 2 s, an equipment contact to 1 after 5 s. No other contact may change. Let go, and it goes back: an alarm contact after 0.2 s, an equipment contact after 5 s.
5. Hold the ground wire on an alarm contact until it is 0. Lift it as briefly as you can, ten times, at least 5 seconds apart. Each lift longer than 0.2 s must be in the records as a 1, and the contact goes back to 0 after 2 s.

The line `contacts:` comes every 30 seconds. Its longest gap between two samples must stay below 50 ms, and its errors at 0.

## 7. PT100 temperatures (S-172)

Checks that the board reads its PT100s through their MAX31865 converters. The pins are in the overlay. Unplug the USB cable and the 24 V supply before you change the wiring of a converter.

1. Start the board. Half a second later the console shows one line for each chip select: `temperature 2001 (CS1) reads 23 degC` with a converter, `is a fault: error -5` without one.
2. Loosen the wire at F+ and RTD+ slowly and take it out. `is a fault` must come within 2 seconds. Put it back: `reads` comes 10 seconds after the last fault. Do the same with RTD- and F- together. With only one of these two out, the temperature stays right if the module joins them.
3. Hold the sensor's metal tip in your hand. The temperature in the records rises.
4. Move the converter's chip select wire from one of the six pins to the next. The temperature must move to the signal of that pin, 2001 for CS1 to 2006 for CS6, and leave the others at `fault`.

What the line of a fault says:

| Console | Meaning |
|---|---|
| `error -5` | The converter does not answer: missing, without power, or a loose SPI wire. Also when it lost its power during a measurement |
| `error -116` | The converter did not finish its measurement |
| `error 0, flags 0xa8` | An open circuit: a wire is off, or the sensor is broken |
| `error 0, flags 0x40` | Below -50 °C: a short circuit, or a loose wire |
| `error 0, flags 0x80` | Above 300 °C |
| `error 0, flags 0x00` | The temperature jumped by more than 2 °C within a second: a wire is coming loose |

Other flags can show while a wire is being moved.

The line `temperatures:` comes every 30 seconds. `late` must stay at 0.

## 8. Network at startup (S-173)

Checks that the first network message goes out at every start. Repeat it after every change of the Zephyr version, the network driver or the patches in `firmware/patches/`. It needs the network cable, but no broker.

1. Start the board 40 times, with at least 6 seconds each time. The reset button does it, or this command: `LinkServer probe '#1' wiretimedreset 50`.
2. Each time, `network address obtained` must come within 2 seconds after `Link speed`.
3. The line `abandoning 1 outstanding transmit frames` must never come after `Link speed`. It means that a message got stuck.

Fewer starts are not enough: the fault is a matter of timing, and with some builds it came at only one start in ten.

## 9. Device key (S-174)

Since S-174 the device key is encrypted with a key that only this chip can make. A key from an older image, or a flash copy from another board, cannot be opened: the console shows `device key not usable`, the records are kept in the log, and the board does not make a new key by itself.

**A new key is a new identity: the old certificate no longer fits.** To replace the key on purpose:

1. Power the board over USB only. Erase the certificates and the key, and nothing else. Never use a full chip erase.

   ```bash
   LinkServer flash -u none MCXN947:FRDM-MCXN947 erase-range 0x101F4000 0xC000
   ```

2. Load an image built with `-DCONFIG_TANK_PROVISIONING_CSR=y`. The console shows `device key made` and the new request.
3. Sign it and load `certs.hex` as in S-166 (`provision_device.py pack`).
4. Load the normal image. The console shows `device key found` and `device certificates usable`.

Check after every change of the Zephyr version or of the storage key code, before the image goes onto a board with a key you need: the same key must be found after 30 restarts, after a power cycle, and after loading the new image over the old one.

## 10. 4-20 mA inputs (S-175)

Checks that the board reads the two level loops through an AD4111. **Not done yet: there is no AD4111 on the bench.** The chip select and the inputs below are proposals the EE has to confirm.

**Never put 24 V straight across a current input.** It destroys the AD4111. The transmitter or the current source must be in series, and nothing of the loop goes to the FRDM.

| AD4111 | FRDM |
|---|---|
| SCLK, DIN, DOUT | SCK, MOSI, MISO of the PT100 converters |
| CS | D6 (P1_2) |
| Supply and ground | As the EE says |
| IIN0+ and IIN0- | Loop 1, radar level (1001) |
| IIN1+ and IIN1- | Loop 2, pressure level (1002) |

1. Without the chip, the console shows `is a fault` once for each level, and the PT100s read as before.
2. Fit the chip with the power off. Set 4, 8, 12, 16 and 20 mA. The console shows for example `level 1001 (input 1) reads 12000 uA`, and the records must be within 0.1 mA of a multimeter in the loop.
3. Take a wire of the loop off. `is a fault` must come within a second. Put it back: `reads` comes 10 seconds after the last fault. Do the same with the chip's supply.
4. Set 3.8 and 20.5 mA: `out-of-range` in the records, with the value. Set 3.5 and 21.5 mA: `fault` without one.
5. Move the source to the other loop. The value must move to the other signal.
6. Leave it for 10 minutes at 12 mA while the board sends, with a PT100 connected.

What the line of a fault says:

| Console | Meaning |
|---|---|
| `error 0` | The chip works. The current is below 3.6 or above 21 mA: near 0 is a broken loop |
| `error -77` | No answer, or a garbled one: no chip, no supply, or a wrong SPI wire |
| `error -5` | The answer is not an AD4111's, or it lost its settings. The next round sets it up again |
| `error -116` | The chip answers but does not finish a measurement |
| `error -19` | The SPI bus could not be set up |

The line `levels:` comes every 30 seconds. `late` must stay at 0.

## 11. AWS IoT Core (S-177)

The same tests against AWS instead of Mosquitto. The steps in AWS are in `docs/stories/S-177-frdm-iot-core.md`; the tech lead does them. The endpoint stays outside the repository, like every address.

1. Sign the board's kept request again and pack it with Amazon Root CA 3 as the broker's CA (`provision_device.py pack --broker-ca AmazonRootCA3.pem`). Only this root fits the board: AWS shows it to a client with a P-256 key, and Root CA 1 is an RSA certificate, which the board cannot read.
2. Build the image with the endpoint as `CONFIG_TANK_MQTT_BROKER_HOST`, on the command line only.
3. Load the image first and keep the old certificates. The board must refuse AWS: `no broker connection (-113)`. The reason, `-0x2700`, shows only in an image with `CONFIG_NET_LOG=y`.
4. Load the new `certs.hex`. It writes only the certificate partition, and the key stays. The console shows `connected to the broker`.
5. Read with `mosquitto_sub` as in section 3, with the endpoint, the reader's own certificate, `-i bench-reader -c`, and the board's exact topic. The policy allows no `tank/#`.
6. For the outages of section 5, unplug the cable, and choose "Deactivate" for the board's certificate in place of stopping the broker. Never "Revoke". AWS disconnects the board after up to some minutes, so count the 5 minutes from the last message.

Do not stop the reader while the board sends. AWS keeps its messages for an hour and delivers them out of order when it returns, and a message that the reader had confirmed but not saved is gone.

To go back to Mosquitto, load the old `certs.hex` and an image with the PC's address.
