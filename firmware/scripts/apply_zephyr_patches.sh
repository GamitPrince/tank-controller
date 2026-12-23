#!/usr/bin/env bash
# Applies firmware/patches/*.patch to a Zephyr tree (S-168).
#
#   bash firmware/scripts/apply_zephyr_patches.sh [zephyr directory]
#
# The directory defaults to $ZEPHYR_BASE. A patch that is already there is
# skipped, so running this twice is safe. A patch that no longer fits is an
# error: look at whether the Zephyr in use still needs it.
set -euo pipefail

PATCH_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../patches" && pwd)"
ZEPHYR_DIR="${1:-${ZEPHYR_BASE:-}}"

if [ -z "$ZEPHYR_DIR" ]; then
	echo "error: give the Zephyr directory, or set ZEPHYR_BASE" >&2
	exit 1
fi
# Below another repository's root, git apply skips every file and says nothing.
if [ -n "$(git -C "$ZEPHYR_DIR" rev-parse --show-prefix)" ]; then
	echo "error: $ZEPHYR_DIR is not the root of a Git checkout" >&2
	exit 1
fi

for patch in "$PATCH_DIR"/*.patch; do
	name="$(basename "$patch")"
	if git -C "$ZEPHYR_DIR" apply --check --reverse "$patch" 2>/dev/null; then
		echo "$name: already applied"
	elif git -C "$ZEPHYR_DIR" apply "$patch"; then
		echo "$name: applied"
	else
		echo "error: $name does not fit this Zephyr version" >&2
		exit 1
	fi
done
