# S-139: Mark S-131, S-137 and S-138 done in the stories README

- Story ID: S-139 (issue #292). Type: story (docs), priority Should. Points: 1.
- Component: docs (`docs/stories/`). Review flag: one collaborator other than the author. Not a safety path; `.github/` and `interfaces/` are not touched; no code, no dependency. Same kind of story as S-136 (PR #287), which marked S-135 done.

## Goal
Make the status table in `docs/stories/README.md` match GitHub: three stories whose PRs have merged still say **In progress**.

## Phase check
Phase 1 documentation. Nothing is sent to a device and nothing touches trips, interlocks, safe states or the hardwired safety chain (AGENTS.md section 1).

## Component(s)
Docs: `docs/stories/README.md` only, plus this spec.

## Review flags
One collaborator other than the author. No EE review, no `safety` label, no interfaces review.

## Decisions already made
- A merged story's row reads `**Done** (S-xxx, #PR)`, the PR being the one that merged it, as the S-135 row does (S-136).
- Facts, checked with `gh pr view` on 8 Dec 2026:
  - S-131 FRDM board overlay: PR #283 merged 2026-12-08 (issue #282).
  - S-137 dashboard real API client: PR #290 merged 2026-12-08 (issue #288).
  - S-138 dashboard screen wiring: PR #291 merged 2026-12-08 (issue #289).
- S-136 added no CHANGELOG line, so this story adds none either.

## Files to create or change
- `docs/stories/S-139-mark-stories-done.md`: this spec.
- `docs/stories/README.md`:
  - S-131 row: **In progress** becomes **Done** (S-131, #283).
  - S-137 row: **In progress** (#288) becomes **Done** (S-137, #290).
  - S-138 row: **In progress** (#289) becomes **Done** (S-138, #291).
  - A new S-139 row after S-138, **In progress** (#292), pointing at this spec.
  - The rest of each row (title, points, notes) is unchanged.

## Interfaces touched
None.

## Acceptance criteria
- The three rows say **Done** with the merged PR number, in the S-135 row's form.
- The S-139 row exists and links this spec.
- No other row, no code, no story card or RSD changes; the diff touches only the two files above.

## Test plan
Docs only, no simulator or bench. Check the diff with `git diff origin/develop` (four README lines plus the new spec) and the rendered table on the PR. `pr-policy` and `ci-gate` must pass.

## Out of scope
Any other row (including S-136, which has no row, and the duplicate S-131 ID on issue #270); `AGENTS.md`; `CHANGELOG.md`; story cards and the RSD; marking S-139 itself done (a later docs story does that after merge).

## Open questions
None.

## PR checklist notes
Branch `feature/S-139-mark-stories-done` from `origin/develop`. Title `docs(docs): mark S-131, S-137 and S-138 done in the stories README (S-139)`. `Closes #292`. All seven checklist items ticked honestly; "Tests added or updated" is ticked as `pr-policy` requires on a docs-only PR, the check being the diff review above. Co-author prinz-assists only.
