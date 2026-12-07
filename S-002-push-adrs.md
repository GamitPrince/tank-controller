# S-002 spec: Push the architecture decision records (ADRs) to the repo

Story: S-002 (P1-00, Phase 3 of the playbook: Architecture and System Design). Component: docs. Phase check: documentation only, no code, no safety function touched.
Read `AGENTS.md` first (section 3 has the verified `pr-policy` facts). This spec follows its rules. If they conflict, stop and ask.
Revised 19 Nov 2026 after checking the real repo files; the first version of this spec had wrong assumptions about `Refs` and issue numbers.

## Goal
Get the confirmed ADRs from the tech lead's local `docs/adr/` into the repository through pull requests, one PR per ADR, following the repo rules. Do not change what the ADRs say.

## What is true today (verified from the repo zip)
- Untracked local files, ready to push: `ADR-0003-firmware-zephyr-c.md`, `ADR-0004-communications-architecture.md`, `ADR-0005-security-design.md`, `ADR-0006-esp32-firmware.md`, `ADR-0007-cloud-architecture.md`, `ADR-0008-backend-and-dashboard.md`, `ADR-0009-ci-and-deployment.md` (49 to 75 lines each; no secrets found).
- **ADR-0002 is NOT in the folder.** It waits for the EE. Do not push it and do not write it.
- ADR-0001 is already tracked in the repo as `0001-public-repository-on-github-free.md` (Proposed). Do not touch it.
- Also in the folder: `README.md` (ADR index), `template.md`, `PUSH-GUIDE.md`. Do NOT push `PUSH-GUIDE.md`: it uses the PR scope `docs(adr)`, which `pr-policy` rejects, and it suggests `Refs`, which `pr-policy` does not accept. `README.md` may go in its own PR only if the tech lead asks.
- The local clone is on `feature/S-001-practice-pr` (not `develop`) and 23 tracked files show as modified. They differ only in line endings (CRLF) because the repo file `gitattributes` is missing its leading dot. Do not commit them and do not clean them up.
- Practice PR #2 is still open and unmerged.
- ADR-0003 to 0009 are CONFIRMED by the tech lead (17-19 Nov 2026). Each becomes Accepted when its PR gets one approval from any one of ArkinGamit, SHINE-18 or gamitriyan-del (tech lead decision, 20 Nov 2026; the ADR files still say "all three developers" until their status lines are amended). The ADR files themselves say "Not yet pushed to GitHub"; leave that text alone.
- You are a courier, not an editor.

## Do NOT
- Edit the wording, status, or numbering of any ADR (not even typos; list them in your report).
- Edit `.github/`, `pr-policy.yml`, CODEOWNERS, rulesets, or scripts.
- Push to `main` or `develop`, merge, or approve any PR.
- Use `git add -A`, `git add .`, `git commit -a`, `git stash`, `git reset` or `git checkout .` in the tech lead's working copy.
- Commit anything except the one ADR file for that PR. No hardware files, no secrets, no spec files, no `AGENTS.md`, no `PUSH-GUIDE.md`.
- Create issues before the tech lead picks an option below.

## Step 1: Check, change nothing (report and wait)
1. Run `git status`, `git branch --show-current`, `git config user.email` (must be `princ3gamit20561@gmail.com`) and `gh auth status`. Do NOT switch branches in this working copy.
2. List `docs/adr/` and confirm the seven expected files above are present, unmodified, and LF line endings. Report anything missing, extra, or oddly named (for example a second ADR-0008 draft named `ADR-0008-dashboard-and-backend.md`, which must NOT be pushed).
3. For each of the seven files report: title, status line, line count, and whether it contains secrets, keys, customer data, or hardware schematic details (it must not).
4. Run `gh issue list --state all --limit 50` and report: does an open issue titled `S-002: ...` exist, and what is its real number? Does the `chore` label exist? Does the milestone `Sprint 1` exist? Which issue and PR numbers are already used?
5. Check whether practice PR #2 is still open and who has approved.
6. Propose a clean workspace: a **fresh clone** in a sibling folder (for example `git clone https://github.com/GamitPrince/tank-controller tank-controller-adr`), checked out on `develop`, into which you copy only one ADR file at a time. Do not start until the tech lead agrees.
7. STOP and send the report. Wait for the tech lead's choice below.

## Decision needed from the tech lead (do not decide yourself)
`pr-policy` needs `Closes/Fixes/Resolves #N` for an open issue whose title starts with the same story ID as the branch. `Refs #N` is **not** accepted. Merging closes that issue. So one S-002 issue cannot cover seven separate PRs. Options:

- **B (recommended): one small `chore` issue per ADR.** For example reserve S-003 to S-009 for ADR-0003 to ADR-0009, titled `S-003: Add ADR-0003 firmware decision` and so on, label `chore`, milestone Sprint 1. Branch `feature/S-003-adr-0003-firmware` and so on. S-002 stays open as the tracking issue. The last ADR PR may also contain `Closes #<S-002 issue number>` (the check passes when at least one linked issue is valid), so S-002 closes when the set is complete. Real story cards then start at S-010; tell me if you prefer other numbers.
- **E: one combined PR** for ADR-0003 to 0009 on branch `feature/S-002-adr-set`, body `Closes #<S-002 issue number>`. Simplest and uses one issue, but reviewers approve the whole set at once (about 450 lines; the 300-line limit is only a warning).

Do not use `Closes` on S-002 in the first of several PRs, and do not reopen an issue by hand after each merge.

## Step 2: Open the PRs (after the tech lead answers)
Order: ADR-0003, 0004, 0005, 0006, 0007, 0008, 0009 (option B). For each ADR, in the clean clone:
1. `git checkout develop && git pull`
2. Create the branch named in the chosen option. Pattern must be `feature/S-NNN-short-description` (lowercase; no `docs/` prefix).
3. Copy in only that ADR file. `git add docs/adr/<that file>` (the exact path only). Commit: `docs(docs): add ADR-000X <topic>`.
4. Push and open a PR into `develop`:
   - Title: `docs(docs): add ADR-000X <topic>` (scope must be `docs`, not `adr`).
   - Body: `Closes #<that ADR's issue number>` plus the full PR template with all 7 checklist items ticked. For items that do not apply (tests, coverage) tick them and write "N/A, docs only" beside the item, as in practice PR #2. Do not tick the safety or interfaces items unless they are true.
   - Add the line: "Status in the file: Confirmed by tech lead on <date from the ADR>; becomes Accepted when one collaborator other than the author approves."
   - Labels: `docs`; milestone Sprint 1.
5. Wait for CI: `pr-policy`, `ci-gate`, `interfaces-review` and `docs-links` must be green. If one fails, fix only what your PR controls (title, body, branch name, issue link) and tell me. Never change a check.
6. Each branch comes from `develop`; do not stack branches. Start the next only after the previous PR is open and green.

## Step 3: Report
Send one table: ADR, issue number, branch, PR number and URL, CI status, who still needs to approve. Note that `gamitriyan-del` has accepted the invitation and can give the one approval that makes an ADR Accepted; ArkinGamit and SHINE-18 can too once they accept their invitations. List anything you noticed but did not change.

## Known problems seen, to fix in separate stories (do NOT fix now)
- `gitattributes` lacks the leading dot, so line endings are not enforced and `git status` is noisy on Windows (small chore story: rename, then `git add --renormalize`).
- ADR-0001 and ADR-0005 decision 4 should mention tech lead authority (ADR-0009 rule 7, not yet applied in GitHub); ADR-0001 should say hardware schematics and review records stay private and the repo stays public for now.
- `PUSH-GUIDE.md` in `docs/adr/` has the wrong PR scope; correct or delete it later.
- `firmware/src/` placeholders (`control/`, `analytics/`, `drivers/`) do not match ADR-0003; `gateway/` is obsolete under ADR-0004 but CI, README and CODEOWNERS comments still mention it.
- RSD requirements FR-COM-01, FR-COM-05, NFR-05, NFR-09 and FR-HMI-06 need rewording and the story cards need updating (Claude Docs, not repo files).

## Acceptance criteria
- Each of ADR-0003 to 0009 is in an open PR into `develop` (one per ADR under option B), unchanged from the local text.
- Every PR passes `pr-policy`, `ci-gate`, `interfaces-review` and `docs-links`.
- No PR contains any file except its one ADR file; no secrets, hardware files, customer data, README, template or PUSH-GUIDE.
- S-002 is not closed by any merge except the last.
- Nothing was merged or approved by the agent; the tech lead's working copy was not modified.
- Final report delivered as described.

## Out of scope
ADR-0002, editing ADR-0001, editing ADR content, creating story issues for the P1 stories, fixing `gitattributes`, any code, Terraform or cloud resources.
