# S-110: Bump PyYAML to 6.0.4 (simulator)

- Story ID: S-110 (issue #225).
- Chore. Points: 1. Component: simulator (`simulator/`), the pinned dependencies. Review flag: one collaborator other than the author. Not a safety path; no `interfaces/` change; no code change.

## Goal
Clear the PyYAML half of Dependabot PR #216 by raising the `PyYAML` pin in `simulator/requirements-dev.txt` from 6.0.3 to 6.0.4 through our own policy-compliant story PR. Dependabot's branch (`dependabot/pip/...`) cannot pass `pr-policy`, which wants `feature|bugfix|hotfix/S-xxx-...`, so the bump is redone here, as S-026 raised the simulator pins and S-109 did the same bump for the firmware. #216 is then closed as superseded.

## Phase check
Phase 1. One pinned version of a developer and CI dependency. PyYAML reads the signal list in `interfaces/` so the simulator can produce every signal (S-018); it runs on a developer's or CI's machine, never on a device, and nothing here reaches one.

## Decisions already made
- **Policy for dependency bumps that cannot pass `pr-policy`:** redo them as our own small story PR, then close the Dependabot PR as superseded (precedent S-026, S-109).
- **S-028, recorded in the file's own header:** cbor2 stays on 5.9.0 and `pyproject.toml` keeps `<6`, because the simulator, firmware and backend write and read the records of `interfaces/records.cddl` and move together or not at all. #216's cbor2 6.3.0 bump, and its widening of the ceiling to `<7`, therefore need the tech lead's decision and a story covering the backend too (see Out of scope).
- **`simulator/requirements-dev.txt`:** pins are bumped deliberately, in their own commit (the file's header note).

## Files to create or change
- `simulator/requirements-dev.txt`: `PyYAML==6.0.3` to `PyYAML==6.0.4`, one line, nothing else.
- This spec, `docs/stories/README.md`, `CHANGELOG.md`.

## Interfaces touched
None. `simulator/pyproject.toml` already allows `PyYAML>=6.0.1,<7`, so its range is unchanged.

## Acceptance criteria
- The diff is exactly the one-line pin bump, which is #216's PyYAML change.
- cbor2 stays at `5.9.0` and `pyproject.toml` keeps `cbor2>=5.6,<6`.
- No code, test, workflow, `interfaces/`, `pr-policy` or CODEOWNERS change.
- The `simulator-test` CI job, which installs `requirements-dev.txt` and runs the tests with the 80% coverage gate, is green.

## Test plan
`PYTHON=python bash scripts/ci/run-component.sh simulator` in Git Bash (it makes its own virtual environment and installs the pinned versions), and the `simulator-test` job in GitHub CI. A patch bump of a YAML reader needs no new test: the existing suite reads the signal list on nearly every path. No bench test; nothing touches hardware.

## Out of scope
- **cbor2 5.9.0 to 6.3.0, and the `<6` to `<7` widening** in #216: against S-028 until the tech lead decides otherwise, and a move would have to raise `backend/requirements-dev.txt` and both `pyproject.toml` ceilings in one story, after reading cbor2 6.0's breaking changes against our encoder and decoder.
- Any other pin in the file, any code change, and Dependabot's own configuration (whether to tell it to leave cbor2's major version alone is the tech lead's call).
- Dependabot PR #216 itself, which is closed as superseded by hand once this merges.

## Open questions
None.

## PR checklist notes
No safety path, no `interfaces/` change. One approval from a collaborator other than the author. Title `chore(simulator): bump PyYAML to 6.0.4 (S-110)`.
