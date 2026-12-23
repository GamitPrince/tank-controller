# Patches to the pinned Zephyr

Fixes that Zephyr has already accepted but that are not in the version we pin (4.5.0, ADR-0003). `firmware/scripts/apply_zephyr_patches.sh` applies them; `firmware/ci.sh` runs it after fetching Zephyr. For a board image built any other way, run it once on that Zephyr tree:

```
bash firmware/scripts/apply_zephyr_patches.sh <path to zephyr>
```

| Patch | Upstream | Why | Remove when |
|---|---|---|---|
| `0001-phy-mii-link-recovery.patch` | Commit `b11cb0df`, PR 129710, 18 Dec 2026 | A cable reconnected while the board runs was not always detected (S-159, S-168) | The pinned version has this commit |

Only add a fix that is already merged upstream, unchanged. Each needs a story.

Before moving a Zephyr tree to another version, undo the patches with `git -C <path to zephyr> apply -R <patch>`; Git may otherwise refuse the change.
