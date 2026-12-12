#!/usr/bin/env python3
"""
Provision the ESP32 NVS partition with device credentials.

Reads .env, writes credentials to NVS binary at 0x9000 (64 KB), flashes to board.
Works around nvs_partition_gen.py's Windows path-resolution issue by using
the tool programmatically and embedding PEM content directly.

Usage:
  python provision.py                 # Read .env, generate binary, flash to COM6
  python provision.py --only-generate # Generate binary only (provisioning.bin)
"""

import csv
import os
import sys
import subprocess
from pathlib import Path
import argparse
import tempfile

def read_env(env_path):
    """Read .env file and return dict of key=value pairs."""
    env = {}
    if not env_path.exists():
        raise FileNotFoundError(f"Missing {env_path}")

    with open(env_path) as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            if "=" in line:
                key, val = line.split("=", 1)
                env[key.strip()] = val.strip()
    return env

def read_pem_files(env, keys_to_read):
    """Validate PEM file paths from env (do not read content).

    Returns paths for use with encoding=file in the CSV. This preserves
    newlines and PEM structure as-is, without CSV escaping (S-150 defect 3).
    """
    pems = {}
    for key in keys_to_read:
        if key not in env:
            raise ValueError(f"Missing {key} in .env")

        path = Path(env[key])
        if not path.exists():
            raise FileNotFoundError(f"File not found: {path}")

        pems[key] = str(path)

    return pems

# .env key -> NVS key the esp32/app firmware reads (iot_glue_espidf.c).
ENV_TO_NVS_KEY = {
    "TANK_DEVICE_ID": "device_id",
    "TANK_WIFI_SSID": "wifi_ssid",
    "TANK_WIFI_PASS": "wifi_pass",
    "TANK_MQTT_URI": "mqtt_uri",
}

def create_csv_with_embedded_pems(env, pems, csv_path):
    """Create CSV for nvs_partition_gen.py with PEM content embedded.

    nvs_partition_gen expects exactly four columns `key,type,encoding,value`;
    the namespace name is the `key` of the `namespace` row. String values are
    plain strings. PEM files use type=file with encoding=string: the generator
    reads the file named in `value` because the *type* is `file`, and stores it
    with the `string` encoding, which keeps the newlines and appends the NUL
    byte mbedTLS needs (S-150 defect 3, S-156 finding 1). `file` is not itself
    an encoding; using it as one makes the generator stop with
    "file: Unsupported encoding" and no binary.
    """
    rows = [
        ["key", "type", "encoding", "value"],
        ["tank", "namespace", "", ""],
    ]

    for env_key, nvs_key in ENV_TO_NVS_KEY.items():
        if env_key in env:
            rows.append([nvs_key, "data", "string", env[env_key]])

    for nvs_key, pem_path in pems.items():
        rows.append([nvs_key, "file", "string", pem_path])

    with open(csv_path, "w", newline="") as f:
        csv.writer(f).writerows(rows)

    print(f"Created provisioning CSV: {csv_path}")

def generate_nvs_binary(csv_path, bin_path, idf_path):
    """Generate NVS binary using esp-idf's nvs_partition_gen.py."""
    gen_tool = idf_path / "components" / "nvs_flash" / "nvs_partition_generator" / "nvs_partition_gen.py"

    if not gen_tool.exists():
        raise FileNotFoundError(f"nvs_partition_gen.py not found at {gen_tool}")

    cmd = [
        sys.executable,
        str(gen_tool),
        "generate",
        str(csv_path),
        str(bin_path),
        "0x10000",  # 64 KB partition size
    ]

    print(f"Running: {' '.join(cmd)}")
    result = subprocess.run(cmd, capture_output=True, text=True)

    if result.returncode != 0:
        print(f"Error generating NVS binary:\n{result.stderr}")
        raise RuntimeError("NVS binary generation failed")

    print(result.stdout)
    if not bin_path.exists():
        raise RuntimeError(f"Binary not created at {bin_path}")

    print(f"Generated NVS binary: {bin_path} ({bin_path.stat().st_size} bytes)")

def flash_nvs_binary(bin_path, port="COM6"):
    """Flash NVS binary to board via esptool."""
    cmd = [
        sys.executable,
        "-m",
        "esptool",
        "--chip", "esp32s3",
        "--port", port,
        "write-flash",
        "0x9000",
        str(bin_path),
    ]

    print(f"Running: {' '.join(cmd)}")
    result = subprocess.run(cmd, capture_output=True, text=True)

    if result.returncode != 0:
        print(f"Error flashing NVS binary:\n{result.stderr}")
        raise RuntimeError("Flash failed")

    print(result.stdout)
    print(f"Successfully flashed NVS to {port}")

def main():
    parser = argparse.ArgumentParser(
        description="Provision ESP32 NVS with device credentials"
    )
    parser.add_argument(
        "--only-generate",
        action="store_true",
        help="Generate binary only, do not flash"
    )
    parser.add_argument(
        "--port",
        default="COM6",
        help="Serial port for flashing (default: COM6)"
    )
    parser.add_argument(
        "--env",
        type=Path,
        default=Path(__file__).parent / ".env",
        help="Path to .env file (default: .env in app directory)"
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path(__file__).parent / "provisioning.bin",
        help="Output binary path (default: app/provisioning.bin)"
    )

    args = parser.parse_args()

    # Set up paths
    app_dir = Path(__file__).parent
    idf_path = Path(os.environ.get("IDF_PATH", "C:/esp/v6.1.1/esp-idf"))

    if not idf_path.exists():
        print(f"Error: IDF_PATH not found at {idf_path}")
        print("Set IDF_PATH environment variable or install ESP-IDF")
        return 1

    try:
        # Read .env
        print(f"Reading {args.env}...")
        env = read_env(args.env)

        # Validate PEM file paths
        print("Validating PEM files...")
        pem_keys = ["TANK_ROOT_CA_FILE", "TANK_CLIENT_CRT_FILE", "TANK_CLIENT_KEY_FILE"]
        pem_mapping = {
            "TANK_ROOT_CA_FILE": "root_ca",
            "TANK_CLIENT_CRT_FILE": "client_crt",
            "TANK_CLIENT_KEY_FILE": "client_key",
        }
        pems = read_pem_files(env, pem_keys)

        # Create temporary CSV with embedded PEM content
        with tempfile.NamedTemporaryFile(mode='w', suffix='.csv', delete=False) as tmp_csv:
            csv_path = Path(tmp_csv.name)

        try:
            # Map PEM file paths to their content with the correct key names
            pems_mapped = {}
            for env_key, pem_name in pem_mapping.items():
                if env_key in pems:
                    pems_mapped[pem_name] = pems[env_key]

            create_csv_with_embedded_pems(env, pems_mapped, csv_path)

            # Generate binary
            print("\nGenerating NVS binary...")
            generate_nvs_binary(csv_path, args.output, idf_path)

            # Flash if not generate-only
            if not args.only_generate:
                print(f"\nFlashing to {args.port}...")
                flash_nvs_binary(args.output, args.port)
                print("\n✓ Provisioning complete!")

        finally:
            csv_path.unlink(missing_ok=True)

        return 0

    except Exception as e:
        print(f"Error: {e}", file=sys.stderr)
        return 1

if __name__ == "__main__":
    sys.exit(main())
