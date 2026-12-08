# S-142: Record the cbor2 6.x deferral and close S-134

- Story ID: S-142 (issue #299). Type: chore (docs), priority Should. Points: 1.
- Component: docs (root `AGENTS.md`, `docs/stories/`). Review flag: one collaborator other than the author. Not a safety path; `.github/` and `interfaces/` are not touched; no code, no dependency change. **No pin moves in this story**: cbor2 stays at 5.9.0 everywhere.

## Goal
S-134 (upgrade cbor2 to 6.3.0) was declined for Phase 1 by the tech lead on 7 Dec 2026, when PR #279 was closed, but nothing in the repository records that decision: issue #274 is still open, and S-141 put S-134 on AGENTS.md's "open candidates" list, so the next agent would offer to start work the tech lead has already refused. Record the deferral where an agent reads it, and close the issue.

## Phase check
Phase 1 documentation. Nothing is sent to a device; nothing touches trips, interlocks, safe states or the hardwired safety chain (AGENTS.md section 1). This story **prevents** Phase 2 work from being started early (section 11) rather than doing any.

## Component(s)
Docs: root `AGENTS.md` (section 10 text only), `docs/stories/README.md`, this spec.

## Review flags
One collaborator other than the author. No EE review, no `safety` label, no interfaces review.

## Decisions already made
- **The decision being recorded** (tech lead, on PR #279, 7 Dec 2026): cbor2 6.3.0 is not planned for Phase 1; it goes to the Phase 2 backlog once Phase 1 is stable; cbor2 stays pinned at 5.9.0. Reason given: 6.x is a major version of the library that writes the records `interfaces/records.cddl` describes, and per ADR-0004 decision 6 and S-028 the firmware, simulator and cloud backend "move together or not at all", so the upgrade needs coordinated work across all three decoders.
- The pins already match that decision and are **not** changed here: `cbor2==5.9.0` in `simulator/requirements-dev.txt`, `backend/requirements-dev.txt` and `backend/requirements.txt`; `cbor2>=5.6,<6` in `simulator/pyproject.toml` and `backend/pyproject.toml`. Each file's header comment already explains why; no edit is needed.
- Confirmed while checking this (worth recording, since issue #274 is misleading on both points): the **firmware does not use `cbor2`** — it encodes CBOR in C (S-044), so "move together" means the two Python pins plus proof that the C encoder's bytes still decode against `interfaces/records.cddl`; and issue #274's own text ("component: simulator", "no breaking changes in CBOR handling") contradicts the tech lead's close comment, which is why the issue is closed rather than re-scoped.
- The tech lead confirmed on 8 Dec 2026 that the deferral stands and that this tidy-up is what should happen instead.

## Files to create or change
- `docs/stories/S-142-defer-cbor2-upgrade.md`: this spec.
- `AGENTS.md`, section 10 only:
  - "Not done" paragraph: replace "S-134 (upgrade cbor2 to 6.3.0, issue #274) is open." with a sentence saying cbor2 stays at 5.9.0 for all of Phase 1, that 6.x is **deferred to Phase 2** by the tech lead's decision on PR #279 (7 Dec 2026), and that an agent must not propose or start it in Phase 1.
  - "Order" paragraph: remove "S-134 (cbor2 6.3.0 upgrade)" from the open-candidates list (S-141 added it in error).
- `docs/stories/README.md`:
  - S-140 row: **In progress** (#294) becomes **Done** (S-140, #295).
  - Add the S-141 row as **Done** (S-141, #298) — S-141 never added its own row.
  - Add the S-142 row, **In progress**, pointing at this spec.
- **GitHub, not a file:** close issue #274 with reason *not planned*, carrying a comment that points at PR #279's decision and at this story. Authorised by the tech lead on 8 Dec 2026.

## Interfaces touched
None. `interfaces/records.cddl` is unchanged and the record format does not move.

## Acceptance criteria
- AGENTS.md section 10 states the Phase 1 pin (5.9.0) and the Phase 2 deferral, and no longer lists S-134 as an open candidate.
- Nothing in the repository still implies S-134 is available Phase 1 work.
- Issue #274 is closed as not planned, with the reason discoverable from the issue itself.
- `docs/stories/README.md` shows S-140 and S-141 as Done with their PR numbers, and S-142 as In progress.
- No dependency pin, `pyproject.toml` ceiling, lock file or code changes; the diff touches only the three files above.

## Test plan
Docs only, no simulator or bench. Check: `grep -rn "cbor2" AGENTS.md docs/stories/README.md` reads consistently with the pins; `grep -rn "cbor2==" simulator backend --include=*.txt` still shows 5.9.0 everywhere; `gh issue view 274` shows closed/not planned. `pr-policy` and `ci-gate` must pass.

## Out of scope
The upgrade itself (Phase 2); any pin, ceiling or lock-file change; re-scoping or rewriting issue #274 rather than closing it; `interfaces/`; the RSD and story cards; adding a `phase-2` label (none exists, and creating labels is not this story's business).

## Open questions
None.

## PR checklist notes
Branch `feature/S-142-defer-cbor2-upgrade` from `origin/develop` (the `chore/` prefix fails `pr-policy`, which allows only `feature`/`bugfix`/`hotfix`/`release` — learned in S-141). Title `chore(docs): record the cbor2 6.x deferral and close S-134 (S-142)`. `Closes #299`. All seven checklist items ticked honestly; "Tests added or updated" ticked as the docs-only check above. Co-author prinz-assists only.
