# S-140: Correct PROJECT-STATUS.md and clarify three README rows that read as a real AWS deployment

- Story ID: S-140 (issue #294). Type: bug (docs), priority Should. Points: 2.
- Component: docs (`docs/stories/`, root). Review flag: one collaborator other than the author. Not a safety path; `.github/` and `interfaces/` are not touched; no code, no dependency.

## Goal
Two problems found while closing S-139:

1. `PROJECT-STATUS.md` (added by PR #283, S-131) claims all 130 Phase 1 points are merged and that Cognito, IoT Core, SQS, Docker and Terraform are deployed, with only hardware and ADR-0007 left. That overstates the real state in several places and duplicates `AGENTS.md` section 10 (now the stale one of the two).
2. Three rows in `docs/stories/README.md` (S-113, S-114, S-117) describe AWS resources in wording that reads as a real, deployed account — in particular S-114's "Real queue URL in `iot-credentials/sqs.env`" — when the actual work was Terraform/application code only. Confirmed with the tech lead (8 Dec 2026): **no AWS account was opened for S-113–S-117.** ADR-0007's three gates (Siemens/Astec confirmation, the free-tier IoT Core PoC, the Tiger Cloud sizing check) are still not cleared (AGENTS.md section 10), and AGENTS.md section 11 forbids opening cloud accounts or adding paid services. The wording must not leave that ambiguous.

## Phase check
Phase 1 documentation. Nothing is sent to a device and nothing touches trips, interlocks, safe states or the hardwired safety chain (AGENTS.md section 1). No AWS account is opened or touched by this story; it only corrects text.

## Component(s)
Docs: `docs/stories/README.md`, root `PROJECT-STATUS.md`, this spec.

## Review flags
One collaborator other than the author. No EE review, no `safety` label, no interfaces review.

## Decisions already made
- ADR-0007's three gates are still open (AGENTS.md section 10, "Waiting on people, not on code"); nothing in S-113–S-120, S-124, S-131, S-135, S-137, S-138 or S-139 changes that.
- The tech lead confirmed (8 Dec 2026) that no AWS account or real cloud resource was created for S-113–S-117; all of it is Terraform definitions and backend code, run and tested locally only, matching how S-116's row already reads ("local only, no account opened").
- `docs/stories/README.md` is otherwise accurate story-by-story (verified against `gh pr list --state merged` on 8 Dec 2026); only the three rows below need rewording. `PROJECT-STATUS.md` needs a full rewrite, not a wording fix, because its framing (percentage complete, "blocked only on hardware and gates") is wrong throughout.
- `AGENTS.md` itself is out of date (last updated 28 Nov 2026, S-099; 39 more PRs have merged since) but is the project manager's file; this story does not touch it.

## Files to create or change
- `docs/stories/README.md`:
  - S-113 row: add an explicit "Local only; no AWS account opened" clause, matching S-116's existing wording.
  - S-114 row: remove "Real queue URL in `iot-credentials/sqs.env`" and replace with wording that states the queue is defined in code/Terraform only, no AWS account opened.
  - S-117 row: add "Local only; no AWS account opened" (S3 upload path is mocked/not yet pointed at a real bucket).
  - Add the S-140 row (**In progress**, this story), as the S-139 row was added.
  - Mark the S-139 row **Done** once its PR is known (it already is: #293, merged).
- `PROJECT-STATUS.md`: rewritten so every claim matches `docs/stories/README.md`'s own rows and AGENTS.md section 10's "Not done" / "Blocking any deployment" / "Waiting on people" lists — in particular, no AWS account exists, no Cognito pool, IoT Core rule, SQS queue, Docker image push beyond CI, or Terraform apply has actually run; the dashboard is not deployed; the EE's pin mapping and hardware test records remain the blocker on firmware; ADR-0007's three gates are still unmet. Keep the folder-by-folder structure the file already uses, but every line must be true today, checked against `gh pr list --state merged` and the README.
- `docs/stories/S-140-correct-status-docs.md`: this spec.

## Interfaces touched
None.

## Acceptance criteria
- `docs/stories/README.md`'s S-113, S-114 and S-117 rows no longer read as, or could be read as, a real deployed AWS resource; each says plainly that no AWS account was opened.
- `PROJECT-STATUS.md` contains no claim that contradicts AGENTS.md section 10 or the README's own per-story text (no "130/130 points", no "all gates cleared", no implied real Cognito/IoT Core/SQS/Terraform deployment).
- The S-139 row says **Done** with its PR number; the S-140 row exists and points at this spec.
- No code change; the diff touches only the three files above.

## Test plan
Docs only. Check: read every row touched against the matching PR title and body with `gh pr view <number>`; read `PROJECT-STATUS.md` end to end and confirm each line against AGENTS.md section 10 and the README. `pr-policy` and `ci-gate` must pass.

## Out of scope
`AGENTS.md` itself (project manager's file); opening or checking any real AWS account; the ADR-0007 gates; any code change; story cards and the RSD.

## Open questions
None — the "no AWS account opened" fact was confirmed by the tech lead before this spec was written.

## PR checklist notes
Branch `bugfix/S-140-correct-status-docs` from `origin/develop`. Title `docs(docs): correct PROJECT-STATUS.md and clarify S-113/S-114/S-117 (S-140)`. `Closes #294`. All seven checklist items ticked honestly; "Tests added or updated" ticked as the docs-only check above. Co-author prinz-assists only.
