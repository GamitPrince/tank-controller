# S-109: Bump PyYAML to 6.0.4 (firmware)

- Story ID: S-109 (issue #222).
- Chore. Points: 1. Component: firmware (`firmware/`), the pinned developer tooling. Review flag: one collaborator other than the author. Not a safety path; no `interfaces/` change; no code change.

## Goal
Clear Dependabot PR #215 by bumping the `PyYAML` pin in `firmware/requirements-dev.txt` from 6.0.3 to 6.0.4 through our own policy-compliant story PR. Dependabot's branch (`dependabot/pip/...`) and PR cannot pass `pr-policy` (the branch must be `feature|bugfix|hotfix/S-xxx-...` and the PR must `Closes #N` an open story or chore issue), so the bump is redone here, as S-026 raised the simulator pins. PR #215 is then closed as superseded.

## Phase check
Phase 1. A build-tool pin only. PyYAML is a build-time dependency of the safety-signal generator (`firmware/scripts/gen_safety_signals.py`), which turns the signal list in `interfaces/` into a C table at build time; it runs on the developer's or CI's machine, never on a device, and the generated code is unchanged by the bump. Not a safety path: `firmware/requirements-dev.txt` is tooling, not `firmware/src/safety/`. Nothing reaches a device.

## Decisions already made
- **Policy for dependency bumps that cannot pass `pr-policy`:** redo them as our own small story PR, then close the Dependabot PR as superseded (precedent S-026, simulator pins).
- **`firmware/requirements-dev.txt`:** pins are bumped deliberately, in their own commit (the file's own header note).

## Files to create or change
- `firmware/requirements-dev.txt`: `PyYAML==6.0.3` to `PyYAML==6.0.4`, one line, nothing else.
- This spec, `docs/stories/README.md`, `CHANGELOG.md`.

## Interfaces touched
None.

## Acceptance criteria
- The diff is exactly the one-line pin bump, matching Dependabot #215's diff.
- No code, test, workflow, `interfaces/`, `pr-policy` or CODEOWNERS change.
- The firmware CI job (which installs `requirements-dev.txt` and runs the build and tests, the signal-table generator among them) is green.

## Test plan
CI only. The GitHub firmware job (Ubuntu, fetches Zephyr) installs `requirements-dev.txt` and runs the build and tests. A patch pin bump needs no local firmware CI run (that needs WSL2 and is heavy). No bench test.

## Out of scope
Any code change. Any other pin in the file. Dependabot PR #215 itself (the parent closes it as superseded once this merges).

## Open questions
None.

## PR checklist notes
No safety path, no `interfaces/` change. One approval from a collaborator other than the author. Title `chore(firmware): bump PyYAML to 6.0.4 (S-109)`.
