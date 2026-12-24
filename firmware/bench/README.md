# Bench test broker (S-164)

How to test the FRDM's connection against Mosquitto on a PC. For the bench only: a site uses its own broker, certificates and hardware-protected keys.

The application starts the connection from S-169 on.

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

Each time the board must connect again by itself. Decode the saved messages (`backend/tankapi/records.py`) and check that no sequence number is missing within a boot ID. Repeats are allowed after a reset. Start the reader with `-i bench-check -c` and before the board sends, or the broker accepts messages that nobody saves.
