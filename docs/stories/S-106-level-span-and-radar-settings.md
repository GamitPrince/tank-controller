# S-106: Record S-082's level span and radar settings

- Story ID: S-106 (issue #217).
- Epic: cloud, the cloud half of P1-04. Points: 1. Priority: Should. Component: backend (`backend/`), tests and documentation. Review flag: one collaborator other than the author. Not a safety path; no migration, no dependency, no `interfaces/` change.

## Goal
Land what two S-082 commits held (`d479eb4`, `f342e8c`). They were pushed after PR #168 had merged, so `develop` never got them. The tech lead approved landing them on 30 Nov 2026.

## Phase check
Phase 1, read-only. Tests, one docstring and documentation. No calculation, firmware or stored value changes; nothing is sent to a device.

## Decisions already made
- **Tech lead, 27 Nov 2026:** 4 mA is 0 mm and 20 mA is the tank's full height; the figures vary from customer to customer.
- **S-035:** the transducer range is per-tank configuration, so S-082's two range fields stay (stored by S-085, edited by S-103).
- **ADR-0004 decision 10:** volume is computed in the backend, so the radar must send height, not volume.

## Files to create or change
- `backend/tests/test_level.py`: the made-up table spans 0 to 2000 mm, its full height. `backend/tankapi/level.py`: one docstring.
- `docs/stories/S-082-backend-level-volume.md`: the span, the radar settings and the firmware follow-up.
- This spec, `docs/stories/README.md`, `CHANGELOG.md`.

## Interfaces touched
None.

## Acceptance criteria
- The test table follows the 4 mA = 0 mm, 20 mA = full height span, and a level above the highest point, below the lowest point or past the tank is still `out_of_range`.
- S-082's spec lists the radar settings the calculation relies on, with no make, model or customer data.
- `level.py` has no change outside its docstring.

## What changed from the two commits
Rechecked against the radar's manual on 30 Nov 2026. Corrected:
- `f342e8c` called 3.8 to 20.5 mA the radar's default. The manual disagrees with itself: its settings table gives 4 to 20 mA, its technical data 3.8 to 20.5 mA. The setting is to be made and checked, not assumed.
- `f342e8c` said the firmware reads the start-up current as `fault`. Up to 10 mA in the first 5 ms is inside 4 to 20 mA, so it would read as a level; and exactly 3.6 mA reads `out-of-range`.
- `f342e8c` closed the NE43 question. `loop_level.h` leaves it to the EE, so it stays open.

Dropped: `d479eb4`'s "In review" status for S-082, which is Done.

## Test plan
pytest and ruff on the whole backend, locally on Windows (SQLite; the Postgres tests are skipped) and in GitHub CI (`backend` job). No bench test.

## Out of scope
Any firmware change (the follow-up is recorded in S-082's spec), **enforcing the span rule** (see below), real tank data, any AWS resource and any dashboard screen.

## Resolved by the tech lead, 30 Nov 2026
4 mA is the minimum and 20 mA the maximum on every tank: `range_low_mm` 0 and `range_high_mm` equal to `max_height_mm`, a rule and not merely the usual case. Nothing refuses another range today, so enforcing it in S-103's endpoint and in `StrappingTable` is a follow-up story, together with what to do about a stored configuration that breaks the rule. Not in this story, which changes no behaviour.

## Open questions
1. `[Confirm]` The radar settings come from one manual (two-wire 4 to 20 mA/HART version) and are for the EE to check on the delivered radar. A different radar needs its own check.
2. `[Confirm]` The effect of a 4 to 20 mA current range (a level past either end held at 4 or 20 mA and so read as good) is inferred; the manual does not state it.

## PR checklist notes
No safety path, no `interfaces/` change. One approval from a collaborator other than the author.
