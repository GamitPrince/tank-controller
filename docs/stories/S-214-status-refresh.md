# S-214: Refresh the project status to 2 Jan 2027

- Story ID: S-214 (issue #453). Type: chore (docs). Points: 1.
- Component: docs only. Review flag: one collaborator other than the author. Not a safety path; no code, no dependency, no `.github/` and no `interfaces/` change.

## Goal
Bring `PROJECT-STATUS.md` and the story table up to what GitHub showed on 2 Jan 2027, and correct the lines that were out of date. The tech lead asked for it on 2 Jan 2027.

## Phase check
Phase 1 documentation. Nothing is sent to a device and nothing touches the safety chain. No AWS account is opened or contacted.

## Component(s)
Docs: `PROJECT-STATUS.md`, `docs/stories/README.md`, `CHANGELOG.md`, this spec.

## Review flags
One collaborator other than the author. No EE review, no `safety` label, no interfaces review.

## Decisions already made
Facts read with `gh` and `git` on 2 Jan 2027, at `develop` commit `afe4934`, before this story's issue:
- 216 issues: 215 closed, 1 open (#449, S-213). Closed as *not planned*: #77, #255, #257, #274.
- 236 pull requests: 211 merged, 1 open (#452), 24 closed without merging.
- `develop` is 211 commits ahead of `main`; there are no tags.
- #255 and #257 say that the tech lead discarded that dashboard work on 5 Dec 2026 and that nothing reached `develop`.
- Eight remote branches are left over from merged or closed pull requests.

## Files to create or change
- `docs/stories/S-214-status-refresh.md`: this spec.
- `PROJECT-STATUS.md`: the date line, section 2 and the row about the leftover branches.
- `docs/stories/README.md`: the note above the P1 table, the rows P1-12, P1-17 and P1-20, the totals note, S-212 as done and the row for S-214.
- `CHANGELOG.md`: one line.

## Interfaces touched
None.

## Acceptance criteria
- Every number in the changed lines matches `gh` and `git` for 2 Jan 2027.
- No changed line says that something is deployed, or gives a percentage of Phase 1 done.
- The diff touches only the four files above.

## Test plan
Docs only, no simulator or bench. At review time: `gh issue list --state all`, `gh pr list --state all`, `git rev-list --count origin/main..origin/develop`, `git ls-remote --tags origin`, `git ls-remote --heads origin`. `pr-policy` and `ci-gate` must pass.

## Out of scope
The P1 rows not named above (P1-21 to P1-23 and P1-26 among them); `AGENTS.md`; deleting branches; releases and tags; the RSD and story cards.

## Open questions
None.

## PR checklist notes
Branch `feature/S-214-status-refresh`. Title `docs(docs): refresh the project status to 2 Jan 2027 (S-214)`. `Closes #453`. "Tests added or updated" stands for the checks in the test plan. PR #452 (S-213) changes the same three files apart from this spec: whichever merges second needs `develop` merged into it first.
