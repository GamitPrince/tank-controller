# S-144: Fix the broken audit-bucket-setup workflow

- Story ID: S-144 (issue #303). Type: bug (docs/CI), severity low, priority Should. Points: 1.
- Component: docs and `.github/` (a workflow file is deleted). Review flag: one collaborator other than the author. Not a safety path; `interfaces/` is not touched; no code, no dependency change.
- **Edits `.github/`**, which AGENTS.md section 11 allows only when a spec says so: authorised by the tech lead on 8 Dec 2026, in answer to the survey finding in S-143.

## Goal
Stop a red CI run on every push to `develop`, without losing the runbook it holds.

## The defect
`.github/workflows/audit-bucket-setup.yml` was added with S-117 as documentation: the manual AWS CLI steps to create the audit S3 bucket with Object Lock. It is 64 lines of `#` comments with **no `on:`, `jobs:` or `name:` key at all**. GitHub treats every file in `.github/workflows/` as a workflow, so it starts on each push to `develop` and fails immediately with "This run likely failed because of a workflow file issue." It has failed on every push since it landed, most recently at 11:19 and 11:31 UTC on 8 Dec 2026 (runs 48050133138 and 48050542979). Nothing depends on it running; the failure is pure noise, but it hides real failures and leaves `develop` permanently red.

## Phase check
Phase 1. Documentation and a CI file. Nothing is sent to a device; nothing touches trips, interlocks, safe states or the hardwired safety chain (AGENTS.md section 1). **No AWS account is opened or contacted and no step in the runbook is executed** — the file is moved, not run.

## Component(s)
`.github/workflows/` (one file deleted), `infrastructure/` (one file added), `CHANGELOG.md`, `docs/stories/`.

## Review flags
One collaborator other than the author. `.github/` is a CODEOWNERS path, so the approval must come from a collaborator other than the author (`@GamitPrince`, `@prinz-assists` or `@gamitriyan-del`). No EE review, no `safety` label, no interfaces review.

## Decisions already made
- The runbook is kept, not deleted: it is the only written record of how the Object Lock bucket must be created, and Object Lock cannot be added to an existing bucket.
- It goes to `infrastructure/audit-bucket-setup.md`, beside `infrastructure/terraform/`, `infrastructure/cognito/` and `infrastructure/README.md`, rather than `docs/`: it is infrastructure provisioning, and `infrastructure/` is where the rest of it lives. Moved with `git mv` so the history follows.
- It is rewritten as real Markdown (headed sections, fenced `bash` blocks) instead of a commented-out YAML file, and carries a note saying none of it has been run, that no AWS account exists, and that ADR-0007's three gates come first.
- No workflow is added in its place. There is nothing to automate: the bucket is created once, by hand, by the tech lead, after the gates pass.
- `pr-policy.yml`, `ci.yml`, `interfaces-review.yml`, `terraform.yml` and `backend-docker.yml` are **not** touched.

## Files to create or change
- `.github/workflows/audit-bucket-setup.yml`: deleted (via `git mv`).
- `infrastructure/audit-bucket-setup.md`: the same steps as Markdown, plus the note above.
- `CHANGELOG.md`: the S-117 entry's reference updated to the new path; a Fixed entry for this story.
- `docs/stories/S-117-s3-audit-copy.md`: its two references updated (lines 21 and 38), each noting the move.
- `docs/stories/README.md`: the S-144 row.
- `PROJECT-STATUS.md`: the broken-workflow row in "Known defects and alerts" marked fixed by this story (AGENTS.md section 8, as of S-143). **Sequencing:** that section and the section 8 rule both arrive with S-143 (PR #302), which was still unmerged when this branch was cut, so the edit is made in this PR once #302 is merged and `develop` has been merged in — not skipped.
- `docs/stories/S-144-fix-audit-bucket-workflow.md`: this spec.

## Interfaces touched
None.

## Acceptance criteria
- `.github/workflows/` no longer holds `audit-bucket-setup.yml`, and the next push to `develop` starts no run for it.
- Every step of the runbook survives, readable, at `infrastructure/audit-bucket-setup.md`, with the "not run, no account, gates first" note.
- No reference to the old path is left: `grep -rn "workflows/audit-bucket-setup"` finds nothing outside this spec and the CHANGELOG's historical note.
- No other workflow file changes; `pr-policy`, `ci-gate` and `interfaces-review` still pass.
- `scripts/check_links.py` reports every relative Markdown link resolving.

## Test plan
No simulator or bench; this is a docs and CI-file change. Checks: `scripts/check_links.py` locally; `git log --follow infrastructure/audit-bucket-setup.md` shows the history carried over; after merge, confirm on the next push to `develop` that no `audit-bucket-setup` run appears in `gh run list --branch develop` (the proof the defect is gone).

## Out of scope
Creating the bucket or running any step in the runbook (needs an AWS account, which does not exist, and ADR-0007's gates); automating the bucket creation in Terraform; any other workflow; the vitest advisory (S-145); the stale remote branches.

## Open questions
None.

## PR checklist notes
Branch `feature/S-144-fix-audit-bucket-workflow` from `origin/develop`. Title `fix(docs): move the audit bucket runbook out of workflows (S-144)`. `Closes #303`. All seven checklist items ticked honestly; "Tests added or updated" ticked as the checks above, there being no code. Co-author prinz-assists only.
