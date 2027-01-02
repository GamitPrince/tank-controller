# S-218: Bring the documents up after S-215 to S-217

- Story ID: S-218 (issue #461). Type: chore (docs). Points: 1.
- Component: docs only. Review flag: one collaborator other than the author. Not a safety path; no code, no dependency, no `.github/` and no `interfaces/` change.

## Goal
Bring `PROJECT-STATUS.md` and the story table up to `develop` after S-215, S-216 and S-217 merged, and record a decision. The tech lead asked for it on 2 Jan 2027.

## Phase check
Phase 1 documentation. Nothing is sent to a device and nothing touches the safety chain. No AWS account is opened or contacted.

## Component(s)
Docs: `PROJECT-STATUS.md`, `docs/stories/`, `CHANGELOG.md`.

## Review flags
One collaborator other than the author. No EE review, no `safety` label, no interfaces review.

## Decisions already made
- Facts read with `gh` and `git` on 2 Jan 2027, at `develop` commit `6af7775` (after PR #459 merged), not counting this story's own issue: 220 issues, all closed; 240 pull requests, 216 merged and 24 closed without merging; `develop` 216 commits ahead of `main`.
- The tech lead decided on 2 Jan 2027 that PDF reports and the recording of logins are built in Phase 1. ADR-0008 left PDF reports for later; its amendment comes with the PDF story. How logins are recorded is not chosen yet.

## Files to create or change
- `docs/stories/S-218-status-after-s217.md`: this spec.
- `PROJECT-STATUS.md`: the date line, the backend row, section 2, the row about logins and the order of work.
- `docs/stories/README.md`: S-214, S-216 and S-217 as done, the row for S-218, and the rows P1-18 and P1-23. The S-217 row had landed below the table, at the end of the file; it is moved into the table.
- `docs/stories/P1-23-trends-csv-pdf.md`: the open question about the PDF report.
- `CHANGELOG.md`: one line.

## Interfaces touched
None.

## Acceptance criteria
- Every number in the changed lines matches `gh` and `git` for 2 Jan 2027.
- No changed line says that something is deployed, or gives a percentage of Phase 1 done.
- The diff touches only the five files above.

## Test plan
Docs only, no simulator or bench. At review time: `gh issue list --state all`, `gh pr list --state all`, `git rev-list --count origin/main..origin/develop`. `pr-policy` and `ci-gate` must pass.

## Out of scope
The ADR-0008 amendment; choosing how logins are recorded; code changes, the open defect in the per-minute readings included; `AGENTS.md`; deleting branches.

## Open questions
None.

## PR checklist notes
Branch `feature/S-218-status-after-s217`. Title `docs(docs): bring the documents up after S-215 to S-217 (S-218)`. `Closes #461`. "Tests added or updated" stands for the checks in the test plan. Co-author prinz-assists only.
