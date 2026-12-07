# Task spec: fix the repo review settings after Arkin and Shine left

Read `AGENTS.md` first. This task changes GitHub repository SETTINGS with the `gh` CLI. It is not a code change: no branch, no commit, no PR. It is an explicit, one-off exception to the rule "never edit rulesets", and only for the exact changes listed here. The tech lead (GamitPrince, repo owner) authorises it on 20 Nov 2026.
Repo: `GamitPrince/tank-controller`. You are logged in to `gh` as GamitPrince (scopes: repo, workflow, read:org, gist).

## Why
ArkinGamit and SHINE-18 have left the project. Their invitations expired, but CODEOWNERS and the `interfaces-review` check still name them. The only active code owner is GamitPrince, who cannot approve his own PRs, so any PR touching `interfaces/`, `.github/` or `scripts/` can never be approved. Active team: GamitPrince (owner), gamitriyan-del (EE), prinz-assists (collaborator, Write access).
This task removes the dead invitations, fixes the reviewer variable, and temporarily relaxes the code-owner requirement so that story S-010 (which fixes CODEOWNERS properly) can be reviewed and merged.

## Rules for this task
- Do exactly the three parts below, in order. Nothing else.
- Save every backup and temporary file OUTSIDE the repository (for example in your scratch/temp folder). Never commit them and never `git add` them. The files can contain repo settings.
- Do NOT remove any collaborator. `gamitriyan-del` and `prinz-assists` must still be collaborators when you finish.
- Do NOT add anyone to the ruleset bypass list. Do NOT change any ruleset field except the single one named in Part 3.
- Do NOT edit `.github/rulesets/*.json` in the repo (that file is a definition only; S-010 will update it).
- If any command fails, returns something unexpected, or needs more permission, stop and report. Do not retry with other methods.
- `gh` may not be on PATH in a new shell. Use `$env:Path = "$env:LOCALAPPDATA\Programs\GitHubCLI\bin;$env:Path"` in PowerShell if needed. In PowerShell, pass JSON with `--input <file>`, not inline strings.

## Part 1: cancel the expired invitations
1. List: `gh api repos/GamitPrince/tank-controller/invitations`. Report each invitation: id, invitee login, permissions, expired true/false.
2. Expected: exactly two invitations, for `ArkinGamit` and `SHINE-18`, both expired. If the list differs (other people, or not expired), stop and report.
3. Delete only those two: `gh api -X DELETE repos/GamitPrince/tank-controller/invitations/<id>`.
4. Verify: list invitations again (expect none) and list collaborators `gh api repos/GamitPrince/tank-controller/collaborators --jq '.[].login'` (expect GamitPrince, gamitriyan-del, prinz-assists).

## Part 2: set the INTERFACE_REVIEWERS variable
1. Show the current value: `gh variable get INTERFACE_REVIEWERS --repo GamitPrince/tank-controller` (expected `GamitPrince,ArkinGamit,SHINE-18`). Report it.
2. Set: `gh variable set INTERFACE_REVIEWERS --repo GamitPrince/tank-controller --body "GamitPrince,prinz-assists"`.
3. Verify by reading it back.
Note for the report: until S-010 changes the workflow, a PR touching `interfaces/` needs approval from every login in this list; the PR author counts as having reviewed. So with GamitPrince as author, prinz-assists must approve; Riyan's approval alone will not satisfy `interfaces-review`.

## Part 3: temporarily turn off "Require review from Code Owners" in the ruleset
1. List rulesets: `gh api repos/GamitPrince/tank-controller/rulesets`. Find `protect-main-develop` (expected id 26103640; use the id you see). Do not touch `protect-version-tags`.
2. Back it up: `gh api repos/GamitPrince/tank-controller/rulesets/<id> > <backup-file-outside-repo>` (name it `ruleset-<id>-backup-2026-11-20.json`). Tell the tech lead where it is.
3. In the `pull_request` rule, find the parameter that controls code-owner review (expected `require_code_owner_review: true`). If the key or value is not what you expect, stop and report.
4. Build the update from the backup: change ONLY that one value from `true` to `false`; keep every other field exactly as is (name, target, enforcement `active`, conditions, all rules and parameters, and `bypass_actors` which must stay empty). Send it with `gh api -X PUT repos/GamitPrince/tank-controller/rulesets/<id> --input <modified-file>`. Remove read-only keys (`id`, `source`, `source_type`, `created_at`, `updated_at`, `_links`, `current_user_can_bypass`, `node_id`) from the body if the API rejects them.
5. Verify: GET the ruleset again and diff it against the backup. The ONLY difference must be that one value. Show the diff in your report. Also confirm: enforcement still `active`, required approving review count still 1, required status checks still `ci-gate`, `pr-policy`, `interfaces-review`, bypass list still empty.

## Report
Send a short table: Part, what you changed, before, after, verified (yes/no). Include the backup file location and the exact note: "Code-owner review is currently OFF. Restore it after S-010 merges (Part C)."

## Part C (do NOT run now; only when the tech lead says "S-010 is merged")
Restore the ruleset from the backup: set the same single value back to `true` with the same PUT method, GET, diff against the backup (expect no differences), and report. Do not run this part earlier.

## Not in scope
S-010 itself (CODEOWNERS, workflow, PR template, CONTRIBUTING), adding prinz-assists to CODEOWNERS, the bypass list (ADR-0009 rule 7), any other setting, any code.

## Acceptance criteria
- No invitations remain; collaborators are exactly GamitPrince, gamitriyan-del, prinz-assists.
- `INTERFACE_REVIEWERS` = `GamitPrince,prinz-assists`.
- Ruleset `protect-main-develop` differs from the backup only in code-owner review being off; backup file saved outside the repo.
- Nothing committed, no PR opened.
