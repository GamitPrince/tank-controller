# S-010 spec: Fix the review rules for the new team (one non-author approval)

Story: S-010 (chore). Component: docs, repo settings. Phase check: process and CI only, no firmware, no safety function touched.
Read `AGENTS.md` first. This spec is an explicit exception to its rule "do not edit `.github/`, CODEOWNERS or CI". Only the edits listed here are allowed.
Branch: `feature/S-010-simplify-review-rules`. PR title: `chore(docs): fix review rules for the current team`. Create the issue first: `S-010: Fix review rules for the current team`, label `chore`, milestone Sprint 1 (check with `gh issue list` that S-010 is free).

## Why
ArkinGamit and SHINE-18 have left the project (20 Nov 2026). CODEOWNERS and the `interfaces-review` workflow still name them, and the `interfaces/` rule needs "all three developers", which can no longer be met. The only active code owner is GamitPrince, who cannot approve his own PR, so any PR touching `interfaces/`, `.github/` or `scripts/` is stuck.
Active team: GamitPrince (owner, tech lead), gamitriyan-del (EE), prinz-assists (collaborator).

## Decision (tech lead, 20 Nov 2026)
For every PR, one approval from a collaborator other than the author is enough. This replaces "all three developers" for `interfaces/`. Safety paths (`firmware/src/safety/`, `docs/safety/`) keep the EE's approval; do NOT change that in this story.

## Prerequisite (done by the tech lead in GitHub settings, not by you)
Because of the stuck code-owner rule, this PR itself cannot get a code-owner approval. Before you start, the tech lead must either temporarily turn off "Require review from Code Owners" in ruleset `protect-main-develop`, or add himself to the ruleset bypass list. Do not touch the ruleset yourself. Ask the tech lead to confirm which one was done. He turns the code-owner requirement back on after this PR merges.

## Files to change
1. `.github/CODEOWNERS`: change the owner lines for `/interfaces/`, `/.github/` and `/scripts/` to `@GamitPrince @prinz-assists`. Update the comments (remove "all three developers", remove the dashboard developers). Leave the safety lines (`/firmware/src/safety/`, `/docs/safety/` = `@gamitriyan-del`) exactly as they are. [Confirm] with the tech lead whether `@gamitriyan-del` should also be added to the three non-safety paths.
2. `.github/workflows/interfaces-review.yml`: make the check require one approval from a collaborator other than the author instead of all listed reviewers; keep the check name `interfaces-review` so the ruleset keeps working. [Confirm] this option with the tech lead (alternative: always report success).
3. Repository variable `INTERFACE_REVIEWERS`: tell the tech lead to set it to `GamitPrince,prinz-assists` (a settings change, not a PR change). Do not edit variables yourself.
4. `.github/PULL_REQUEST_TEMPLATE.md`: reword the last checklist item to "Interfaces: this PR does not change `interfaces/`, or another collaborator has been asked to review". Keep exactly 7 checklist items.
5. `CONTRIBUTING.md`: change the "Extra approvals" row for `interfaces/` to "Another collaborator (not you)". Remove mentions of dashboard developers if any.
6. `AGENTS.md`: update the CODEOWNERS and team lines; remove the "Broken since 20 Nov 2026" note.
7. `README.md`, `docs/github-setup.md` and other docs: list any mention of ArkinGamit, SHINE-18 or "dashboard developer"; report them, do not change them in this PR.

## Do NOT
- Weaken the safety approval, the 80% coverage gate, `pr-policy` or any other required check.
- Touch firmware, dashboard, hardware, ADR files or the ruleset JSON.
- Merge or approve the PR.

## Review
One approval from gamitriyan-del or prinz-assists. If neither is possible, stop and tell the tech lead.

## Acceptance criteria
- A PR that changes only `interfaces/` can merge with one approval from a non-author collaborator, with all required checks green.
- A PR that changes `.github/` or `scripts/` can merge with one approval from `prinz-assists` or the EE.
- The PR template still has exactly 7 checklist items; `pr-policy` still passes on an ordinary PR.
- Safety paths still require the EE and the `safety` label.
- `CONTRIBUTING.md`, `AGENTS.md` and the CODEOWNERS comments agree with the new rule.

## Test plan
After merge, open a throwaway PR that touches only `interfaces/.gitkeep` from a branch named `feature/S-010-test` (do not merge it) and show that `interfaces-review` and the code-owner rule are satisfiable by `prinz-assists` alone. Close it afterwards.

## Out of scope
Ruleset bypass for the tech lead (ADR-0009 rule 7), changing the safety rule, who builds the dashboard.

## Open questions
- [Confirm] Add `@gamitriyan-del` as an owner of the non-safety paths?
- [Confirm] `interfaces-review`: one non-author approval, or always-pass?
- [Confirm] Who builds the dashboard now (affects ADR-0008 and the story cards)?
