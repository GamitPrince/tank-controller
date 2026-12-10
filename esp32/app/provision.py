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
    """Read PEM file paths from env and return their content."""
    pems = {}
    for key in keys_to_read:
        if key not in env:
            raise ValueError(f"Missing {key} in .env")

        path = Path(env[key])
        if not path.exists():
            raise FileNotFoundError(f"File not found: {path}")

        with open(path) as f:
            pems[key] = f.read()

    return pems

def create_csv_with_embedded_pems(env, pems, csv_path):
    """Create CSV for nvs_partition_gen.py with PEM content embedded."""
    csv_lines = [
        "namespace,type,encoding,key,value",
        "tank,namespace,,",
    ]

    # String keys from .env (not PEM file paths)
    for key in ["MQTT_BROKER_URL", "WIFI_SSID", "WIFI_PASSWORD", "DEVICE_ID"]:
        if key in env:
            # For CSV, escape quotes and newlines in values
            val = env[key].replace('"', '""')
            csv_lines.append(f'tank,data,string,{key.lower()},{val}')

    # PEM keys: embed content directly (single-line in CSV, nvs_partition_gen will handle)
    for pem_key, pem_content in pems.items():
        # For CSV, replace newlines with \n literals and escape quotes
        val = pem_content.replace('"', '""').replace('\n', '\\n')
        csv_lines.append(f'tank,data,string,{pem_key.lower()},{val}')

    with open(csv_path, 'w') as f:
        f.write('\n'.join(csv_lines))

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

        # Read PEM files
        print("Reading PEM files...")
        pem_keys = ["AWS_IOT_CA_CERT_PATH", "AWS_IOT_CERT_PATH", "AWS_IOT_KEY_PATH"]
        pem_mapping = {
            "AWS_IOT_CA_CERT_PATH": "root_ca",
            "AWS_IOT_CERT_PATH": "client_crt",
            "AWS_IOT_KEY_PATH": "client_key",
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
