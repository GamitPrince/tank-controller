# Patches to the pinned Zephyr

Fixes that the Zephyr version we pin (4.5.0, ADR-0003) does not have. `firmware/scripts/apply_zephyr_patches.sh` applies them; `firmware/ci.sh` runs it after fetching Zephyr. For a board image built any other way, run it once on that Zephyr tree:

```
bash firmware/scripts/apply_zephyr_patches.sh <path to zephyr>
```

| Patch | Source | Why | Remove when |
|---|---|---|---|
| `0001-phy-mii-link-recovery.patch` | Zephyr commit `b11cb0df`, PR 129710, 18 Dec 2026 | A cable reconnected while the board runs was not always detected (S-159, S-168) | The pinned version has this commit |
| `0002-enet-qos-mac-write-gap.patch` | Our own (S-173). Zephyr had no fix on 26 Dec 2026 | The first network message after a start often got stuck, which delayed the address by about 12 seconds | The pinned version writes `MAC_CONFIGURATION` only once when the link comes up, or waits between the two writes. Then repeat the start check in `firmware/bench/README.md` |

If Zephyr has merged a fix, add that one, unchanged. Only if it has none, add our own: as small as possible, proven on the real board, and removed as soon as Zephyr has one. Each patch needs a story.

Before moving a Zephyr tree to another version, undo the patches with `git -C <path to zephyr> apply -R <patch>`; Git may otherwise refuse the change.
