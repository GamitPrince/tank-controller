#!/usr/bin/env python3
"""Bench tool: sign an FRDM's certificate request and pack its certificates (S-166).

  provision_device.py dev-ca --out DIR
      Make a throwaway development CA. Bench units and local tests only.

  provision_device.py pack --csr device.csr --device-id ID --ca-cert CA --ca-key KEY
                           --broker-ca CERT --out DIR
      Check and sign the request, then write device.crt and certs.hex. Flash
      certs.hex with the debug probe; it covers only the certificate partition.

Needs the openssl command. It never sees a device's private key. All output
goes outside the repository. If the CA key has a passphrase, openssl asks.
"""

import argparse
import re
import secrets
import struct
import subprocess
import sys
import zlib
from pathlib import Path

# firmware/src/communications/device_certs.h describes the image.
MARKER = b"TKCT"
FORMAT_VERSION = 1
CERTS_MAX = 4076
# cert_partition in firmware/app/boards/frdm_mcxn947_mcxn947_cpu0.overlay.
PARTITION_ADDRESS = 0x001F4000

DEVICE_CERT_DAYS = 5 * 365  # ADR-0005 decision 7
DEV_CA_DAYS = 10 * 365
DEV_CA_NAME = "Tank-AI DEVELOPMENT CA - bench only"
DEVICE_ID = re.compile(r"[0-9a-f]{32}")
DEVICE_CERT_EXTENSIONS = (
    "basicConstraints=critical,CA:FALSE\n"
    "keyUsage=critical,digitalSignature\n"
    "extendedKeyUsage=clientAuth\n"
)
HEX_BYTES_PER_LINE = 16


class ProvisionError(Exception):
    """A check failed; the message says which."""


def openssl(*args, **kwargs):
    """Run openssl and return its standard output as bytes."""
    result = subprocess.run(["openssl", *map(str, args)], stdout=subprocess.PIPE, check=False, **kwargs)
    if result.returncode != 0:
        raise ProvisionError(f"openssl {args[0]} failed")
    return result.stdout


def output_dir(path):
    """Create path, refusing any folder inside a Git repository."""
    path = path.resolve()
    if any((folder / ".git").exists() for folder in (path, *path.parents)):
        raise ProvisionError(f"{path} is inside a Git repository; choose a folder outside it")
    path.mkdir(parents=True, exist_ok=True)
    return path


def refuse_overwrite(*paths):
    for path in paths:
        if path.exists():
            raise ProvisionError(f"{path} already exists; move it away first")


def check_request(csr, device_id):
    """The request must be signed by its own key and name exactly this device."""
    if not DEVICE_ID.fullmatch(device_id):
        raise ProvisionError("a device ID is 32 lower-case hex digits")
    # Older openssl versions exit with 0 on a bad signature, so read the text.
    result = subprocess.run(
        ["openssl", "req", "-in", str(csr), "-verify", "-noout"],
        capture_output=True, text=True, check=False,
    )
    if result.returncode != 0 or not re.search(r"verify OK", result.stdout + result.stderr):
        raise ProvisionError("the request's signature is not valid")
    subject = openssl("req", "-in", csr, "-noout", "-subject", "-nameopt", "RFC2253").decode().strip()
    if subject != f"subject=CN={device_id}":
        raise ProvisionError("the request is for another device")


def intel_hex(data, address):
    """Encode data as Intel HEX records starting at address."""
    def record(offset, kind, payload):
        body = struct.pack(">BHB", len(payload), offset, kind) + payload
        return ":" + (body + bytes([-sum(body) & 0xFF])).hex().upper()

    lines = []
    upper = None
    for start in range(0, len(data), HEX_BYTES_PER_LINE):
        at = address + start
        if at >> 16 != upper:
            upper = at >> 16
            lines.append(record(0, 4, struct.pack(">H", upper)))
        lines.append(record(at & 0xFFFF, 0, data[start:start + HEX_BYTES_PER_LINE]))
    lines.append(record(0, 1, b""))
    return "\n".join(lines) + "\n"


def build_image(device_der, ca_der):
    if len(device_der) + len(ca_der) > CERTS_MAX:
        raise ProvisionError(f"the certificates take more than {CERTS_MAX} bytes")
    fields = MARKER + struct.pack("<III", FORMAT_VERSION, len(device_der), len(ca_der))
    body = device_der + ca_der
    # The CRC covers the whole image, with its own field as zero.
    crc = zlib.crc32(fields + bytes(4) + body)
    return fields + struct.pack("<I", crc) + body


def make_dev_ca(args):
    out = output_dir(args.out)
    key, cert = out / "dev-ca.key", out / "dev-ca.crt"
    refuse_overwrite(key, cert)
    openssl("ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", key)
    openssl("req", "-x509", "-new", "-key", key, "-sha256", "-days", DEV_CA_DAYS,
            "-subj", f"/CN={DEV_CA_NAME}", "-out", cert)
    print(f"Wrote {cert} and {key}. Development only: never for a site unit.")


def pack(args):
    out = output_dir(args.out)
    cert, image = out / "device.crt", out / "certs.hex"
    refuse_overwrite(cert, image)
    check_request(args.csr, args.device_id)
    openssl("x509", "-req", "-in", args.csr, "-CA", args.ca_cert, "-CAkey", args.ca_key,
            "-set_serial", f"0x{secrets.randbits(127):x}", "-sha256", "-days", DEVICE_CERT_DAYS,
            "-extfile", "-", "-out", cert, input=DEVICE_CERT_EXTENSIONS.encode())
    openssl("verify", "-CAfile", args.ca_cert, cert)
    device_der = openssl("x509", "-in", cert, "-outform", "DER")
    ca_der = openssl("x509", "-in", args.broker_ca, "-outform", "DER")
    image.write_text(intel_hex(build_image(device_der, ca_der), PARTITION_ADDRESS), newline="\n")
    print(f"Wrote {cert} and {image}")


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(required=True)
    dev_ca = commands.add_parser("dev-ca", help="make a throwaway development CA")
    dev_ca.set_defaults(run=make_dev_ca)
    sign = commands.add_parser("pack", help="sign a request and write certs.hex")
    sign.set_defaults(run=pack)
    for name in ("--csr", "--ca-cert", "--ca-key", "--broker-ca"):
        sign.add_argument(name, type=Path, required=True)
    sign.add_argument("--device-id", required=True)
    for command in (dev_ca, sign):
        command.add_argument("--out", type=Path, required=True, help="folder outside the repository")
    return parser.parse_args()


def main():
    args = parse_args()
    try:
        args.run(args)
    except ProvisionError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
