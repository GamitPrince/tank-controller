# S-178: Upgrade cbor2 to 6.3.0 in the simulator and the backend

- Story ID: S-178 (issue #378). Type: story (dependency, security). Points: 2.
- Component: simulator, backend. Review flag: one collaborator other than the author. Not a safety path; `interfaces/` and `.github/` are not touched.

## Goal
Move cbor2, the library that reads and writes the CBOR records, from 5.9.0 to 6.3.0 in the simulator and the backend in one step, before the backend goes online.

## Phase check
Phase 1: the same records are received and decoded. Nothing is sent to a device, and nothing touches trips, interlocks, safe states or the hardwired safety chain.

## Decisions already made
- **The tech lead decided on 29 Dec 2026 to upgrade in Phase 1.** This replaces the deferral to Phase 2 of 7 Dec 2026 (PR #279, recorded in S-142). The reason is new: cbor2's own advisories name holes in 5.9.0. GitHub's database does not list them for 5.9.0, so Dependabot gave no alert.

  | Advisory | Affects | Effect |
  |---|---|---|
  | [GHSA-gg4m-grc6-63f2](https://github.com/agronholm/cbor2/security/advisories/GHSA-gg4m-grc6-63f2) | 5.9.0, fixed in 6.0.0 | A cut-off long text can corrupt memory and crash the process |
  | [GHSA-p6xp-9h6j-r278](https://github.com/agronholm/cbor2/security/advisories/GHSA-p6xp-9h6j-r278) | Before 6.2.0 | Chosen map keys can keep the processor busy for a long time |
  | [GHSA-55vx-2phh-7grr](https://github.com/agronholm/cbor2/security/advisories/GHSA-55vx-2phh-7grr) | 6.1.5 and "earlier 6.x"; 5.9.0 not checked | Shared references can crash the process |

- **Simulator and backend move together** (ADR-0004 decision 6, S-028). The firmware encodes CBOR in C and does not use cbor2 (S-142), so it does not change. The proof is that its real messages still decode.
- The fix for GHSA-p6xp is an option that is off by default. The backend turns it on: `strict_hashable_types=True` allows only text and bytes as map keys, and every key in `interfaces/records.cddl` is text.
- The range becomes `>=6.3,<7` in both `pyproject.toml` files, because 6.3.0 is the first version without a published advisory. The upper bound stays, so that the next major version needs a decision too.
- Dependabot's pull request 374 changed only the simulator and was closed.

## Files to create or change
| Path | Change |
|---|---|
| `simulator/pyproject.toml`, `backend/pyproject.toml` | `cbor2>=6.3,<7` |
| `simulator/requirements-dev.txt`, `backend/requirements-dev.txt`, `backend/requirements.txt` | `cbor2==6.3.0`, and the comments that explain the pin |
| `backend/tankapi/records.py` | The decoder accepts only text and bytes as map keys |
| `backend/tests/test_records.py`, `backend/tests/test_ingest.py` | Tests for the three advisories. One expected message changes: 6.x calls a lone break code invalid CBOR, where 5.9.0 decoded it to an object that was then refused |
| `AGENTS.md`, `PROJECT-STATUS.md`, `docs/stories/README.md`, `CHANGELOG.md` | The new pin and decision, and S-176's row set to Done. `AGENTS.md` section 0 also gets the commit email that the tech lead asked for on 29 Dec 2026 |
| This spec | New |

## Interfaces touched
None. The record format does not change.

## Acceptance criteria
1. cbor2 is 6.3.0 in all three pinned files, and both ranges are `>=6.3,<7`.
2. All simulator and backend tests pass, with at least 80 % coverage each, and the backend's PostgreSQL tests pass in CI.
3. Real messages from the FRDM decode to the same values with 5.9.0 and 6.3.0, and encoding them again gives the same bytes.
4. A payload built after each of the three advisories is refused with a reason, quickly and without a crash.
5. The Docker image builds.
6. `interfaces/`, the firmware and the workflows are unchanged.

## Test plan
- `scripts/ci/run-component.sh simulator` and `backend` in Git Bash, then CI.
- Criterion 3: messages recorded in S-177, decoded on a PC with both versions. The recording stays outside the repository.
- No bench test: nothing on the board changes.

## Out of scope
- Dependabot's settings, the GitHub workflows, any other package, and the different ruff versions of the two components.
- A change to the records or to `interfaces/`.

## Open questions
None.

## PR checklist notes
Branch `feature/S-178-upgrade-cbor2`, title `fix(simulator): upgrade cbor2 to 6.3.0 with the backend (S-178)`, `Closes #378`. No safety path, no `interfaces/` change.
