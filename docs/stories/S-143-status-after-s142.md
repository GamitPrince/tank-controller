# S-143: Update PROJECT-STATUS.md after S-142 and make the update part of Definition of Done

- Story ID: S-143 (issue #301). Type: chore (docs), priority Should. Points: 1.
- Component: docs (root `PROJECT-STATUS.md`, `AGENTS.md`, `docs/stories/`). Review flag: one collaborator other than the author. Not a safety path; `.github/` and `interfaces/` are not touched; no code, no dependency change.

## Goal
Two things, both asked for by the tech lead on 8 Dec 2026:

1. Bring `PROJECT-STATUS.md` up to the state found by a full GitHub survey after S-142 merged, including three things the survey turned up that were not recorded anywhere.
2. Make refreshing `PROJECT-STATUS.md` part of **Definition of Done** (AGENTS.md section 8), so it is updated with every story instead of drifting until someone notices. It had already drifted once: PR #283 added it claiming 130/130 Phase 1 points and a live AWS deployment that does not exist, corrected in S-140.

## Phase check
Phase 1 documentation. Nothing is sent to a device; nothing touches trips, interlocks, safe states or the hardwired safety chain (AGENTS.md section 1). No AWS account is opened or contacted — the survey used `gh` against GitHub only.

## Component(s)
Docs: root `PROJECT-STATUS.md`, root `AGENTS.md` (section 8 only), `docs/stories/README.md`, this spec.

## Review flags
One collaborator other than the author. No EE review, no `safety` label, no interfaces review.

## Decisions already made
Survey facts, read from GitHub with `gh` on 8 Dec 2026 after PR #300 merged at 11:31 UTC:
- **Zero open pull requests and zero open issues.** Stories S-001 to S-142 are all closed; S-037 and S-134 closed as *not planned*.
- Merged today: S-135 (#285), S-136 (#287), S-137 (#290), S-138 (#291), S-139 (#293), S-140 (#295), S-141 (#298), S-142 (#300).
- **`develop` is 140 commits ahead of `main`, and there are no release tags at all.** Nothing has ever been released; Phase 1 has never been cut to `main`.
- **Milestones are barely used:** Sprint 1 has 31 closed issues, Sprint 4 has 4, and Sprint 2 and Sprint 3 are empty, though roughly 100 stories passed through in between.
- **One open Dependabot alert:** medium, `vitest` in `dashboard/package.json` — path traversal / arbitrary file read via `@vitest/mocker`, affecting `>= 2.1.0, < 4.1.11`, patched in 4.1.11, raised 7 Dec 2026. Medium does not block merges under ADR-0009 (High/Critical do).
- **`.github/workflows/audit-bucket-setup.yml` is a broken workflow:** added with S-117, it contains only comments (a manual AWS runbook) with no `on:`, `jobs:` or `name:` key, so GitHub tries to run it on every push to `develop` and fails with a workflow-file error. It failed on the last two pushes. Fixing it edits `.github/`, so it needs its own story and the tech lead's go-ahead (AGENTS.md section 11) and is **out of scope here** — this story only records it.
- **Six stale remote branches** survived their squash-merges: `feature/S-081-refresh-agents-md`, `feature/S-082-backend-level-volume`, `feature/S-125-main-tank-screen`, `feature/S-126-colour-code-with-text`, `feature/S-131-board-overlay`, `feature/S-134-upgrade-cbor2` (the last from closed PR #279).
- Unchanged and still true from S-140 and S-141: no AWS account exists; S-113–S-117's Cognito, IoT Core, SQS, Terraform and S3 work is code and local/mocked tests only; the dashboard runs locally only; ADR-0007's three gates and ADR-0002 are still outstanding; cbor2 stays at 5.9.0 with 6.x deferred to Phase 2 (S-142).

## Files to create or change
- `docs/stories/S-143-status-after-s142.md`: this spec.
- `PROJECT-STATUS.md`: updated to the facts above. Keep the existing shape (folder table, blockers, order, pointer to `docs/stories/README.md` and `AGENTS.md`) and add a short "Repository and release state" section for the `main`/tag/milestone findings and a "Known defects and alerts" section for the broken workflow, the vitest alert and the stale branches. Every line must be checkable with `gh`; no percentages of Phase 1 "done".
- `AGENTS.md` section 8 (Definition of Done): add `PROJECT-STATUS.md` to the list of documents a story updates, alongside the docs and CHANGELOG item. Rule text only; no other section changes.
- `docs/stories/README.md`: S-142 row becomes **Done** (S-142, #300); add the S-143 row, **In progress**.

## Interfaces touched
None.

## Acceptance criteria
- `PROJECT-STATUS.md` states: no open PRs or issues, stories closed through S-142, `develop` 140 commits ahead of `main` with no release tag, the milestone gaps, the open vitest alert with its patched version, the broken `audit-bucket-setup.yml` workflow, and the six stale branches.
- No claim in it contradicts `docs/stories/README.md`, AGENTS.md section 10, or what `gh` reports.
- AGENTS.md section 8 names `PROJECT-STATUS.md` as something each story updates; nothing else in AGENTS.md changes.
- `docs/stories/README.md` shows S-142 Done with its PR number and an S-143 row.
- No code, no workflow, no dependency and no `interfaces/` change; the diff touches only the four files above.

## Test plan
Docs only, no simulator or bench. Check each figure again at review time: `gh pr list --state open`, `gh issue list --state open`, `git rev-list --count origin/main..origin/develop`, `git ls-remote --tags origin`, `git ls-remote --heads origin`, `gh api repos/GamitPrince/tank-controller/dependabot/alerts`, and `gh run list --workflow audit-bucket-setup.yml`. `pr-policy` and `ci-gate` must pass.

## Out of scope
Fixing the broken `audit-bucket-setup.yml` workflow (edits `.github/`: its own story, tech lead decides); upgrading vitest (its own story); deleting the stale remote branches; cutting a release or tagging `main`; assigning milestones; AGENTS.md section 10 (current after S-141 and S-142) and every other section; the RSD and story cards.

## Open questions
None. The three findings are recorded here as defects to schedule, not fixed in this story.

## PR checklist notes
Branch `feature/S-143-status-after-s142` from `origin/develop` (`chore/` fails `pr-policy`; S-141). Title `chore(docs): update PROJECT-STATUS.md after S-142 and add it to Definition of Done (S-143)`. `Closes #301`. All seven checklist items ticked honestly; "Tests added or updated" ticked as the docs-only check above. Co-author prinz-assists only.
