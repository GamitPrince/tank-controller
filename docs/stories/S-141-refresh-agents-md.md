# S-141: Refresh AGENTS.md section 10 to the state after S-140

- Story ID: S-141 (issue #296). Type: chore (docs), priority Should. Points: 3.
- Component: docs (root `AGENTS.md`). Review flag: one collaborator other than the author. Not a safety path; `.github/` and `interfaces/` are not touched; no code, no dependency. **No rule, policy, team fact or safety boundary in AGENTS.md changes** — only section 10's state-of-the-project text.

## Goal
`AGENTS.md`'s header says "Last updated: 28 Nov 2026 (S-099)." 41 more stories (S-100–S-140) have merged since. Section 10 ("Current state and first tasks") is the part that goes stale fastest, and several of its claims are now wrong in ways that could mislead the next agent into re-doing finished work or asking the wrong question. Bring section 10 current, sourced from `docs/stories/README.md` (verified against `gh pr list --state merged` on 8 Dec 2026) and S-140's corrected `PROJECT-STATUS.md`.

## Phase check
Phase 1 documentation. No code, no AWS account opened or checked, nothing touches the safety chain. Section 1 (hard rules), section 2 (team), sections 3–9 (repo/ADR/plant rules) are untouched.

## Component(s)
Root `AGENTS.md`, section 10 only.

## Review flags
One collaborator other than the author. No EE review, no `safety` label, no interfaces review — this is a text correction, not a decision.

## Decisions already made
Facts checked against `gh pr list --state merged` and `docs/stories/README.md` on 8 Dec 2026:
- **A real Postgres CI service already exists** (S-112, PR #230, merged 2026-12-01): `.github/workflows/ci.yml` runs a `timescale/timescaledb:2.30.0-pg18` service, creates the `tankapi_backend` role and sets `TANKAPI_TEST_DATABASE_URL`, so the Postgres-marked backend tests run in CI, not only on a developer's machine. AGENTS.md's "Not done" and "Blocking any deployment" lists both still say this is outstanding; both are wrong.
- **The EE delivered the FRDM pin mapping on 2026-12-08** and S-131 (PR #283, EE-approved, `safety` label) built the real board overlay and bench-tested it on the real board: all 16 digital inputs and all 6 PT100 values read and verified, no write path to the safety chain, test record filed privately by the EE. AGENTS.md's "Not done" list ("no board overlay... no real SPI and GPIO input reads") and "Waiting on people" list ("The EE holds... the pin mapping") are both stale on this point.
- Everything else S-100–S-140 touches (dashboard, backend alarms/thresholds/limits/claim flow, ESP32 host-tested logic, clock sync and watchdog on `native_sim`, raw archive, Cognito/IoT Core/SQS/Docker/Terraform code) matches S-140's corrected `PROJECT-STATUS.md` and is **not** restated here beyond what section 10 needs to stay accurate; this story does not duplicate that file.
- Still genuinely true and unchanged: no AWS account exists (ADR-0007's three gates still unmet — Siemens/Astec written confirmation, the free-tier IoT Core PoC, the Tiger Cloud sizing check); ADR-0002 (hardware) itself is still unwritten; the ESP32's real hardware/network bring-up and the FRDM-to-ESP32 end-to-end test on real boards are still undone; the real silicon watchdog and safe-state reset on actual hardware are still undone (S-123 is `native_sim` supervisor logic only); the dashboard is not deployed anywhere; the backend's own deployment login (beyond the already-granted `tankapi_backend` application role) is still not done; S-134 (cbor2 6.3.0 upgrade, issue #274) is still open.

## Files to create or change
- `docs/stories/S-141-refresh-agents-md.md`: this spec.
- `AGENTS.md`: section 10 only. Proposed replacement text for review (the "Done.", "Not done.", "Blocking any deployment", and "Waiting on people, not on code" paragraphs), to be checked by the tech lead before it goes in:

  - **Done.** (append to the existing paragraph, after "...S-057)"): "Since then, through S-140: settings editing with an audit trail for thresholds and level configuration (S-101–S-104, S-107–S-108), a real Postgres + TimescaleDB service in GitHub CI (S-112, not just the developer's machine), the device claim flow and per-plant/per-tank limits (S-119, S-120), the ESP32's ESP-IDF glue host-tested on Unity (S-121, networking/MQTT-TLS/provisioning logic, not yet on real hardware), clock synchronisation, health signals and a watchdog supervisor on `native_sim` (S-122, S-123), a local raw archive with 90-day retention trimming (S-124), and the full dashboard SPA — scaffold, layout, the one-screen overview with tank mimic, colour design, and (S-137, S-138) a real HTTP client wired to the local backend. **The EE delivered the FRDM pin mapping on 2026-12-08**, and S-131 built the real board overlay and bench-tested it: all 16 digital inputs and all 6 PT100s read correctly on the real FRDM-MCXN947, with no write path to the safety chain (test record filed privately by the EE). Cognito, IoT Core/SQS, a Docker image and Terraform blueprints (S-113–S-117) are written and tested locally or against mocks only — see below."

  - **Not done.** Remove "no real SPI and GPIO input reads (both wait on the EE's pin mapping)" — that is done (S-131). Keep: no board overlay beyond the one bench-tested board revision, no clock-sync wiring or watchdog proven on real hardware beyond `native_sim` (S-122, S-123), no FRDM-to-ESP32 end-to-end test on real boards, no ESP32 real-hardware/network bring-up. Add: "No AWS account exists: the Cognito pool, IoT Core rule, SQS queue, Terraform apply and the S3 buckets referenced by S-113–S-117 are code and local/mocked tests only, not deployed. The dashboard runs only on a developer machine against the local backend; it is not deployed anywhere. The backend's own deployment login (distinct from the already-granted `tankapi_backend` application role, S-104) is not done. S-134 (cbor2 6.3.0 upgrade) is open."

  - **Blocking any deployment.** Remove "a Postgres service in GitHub CI" — done (S-112). Keep and reword: the S3 Object Lock audit copy has no real bucket to copy to; the Cognito user pool has no real AWS account to exist in; ADR-0007's three gates; the backend's deployment login.

  - **Waiting on people, not on code.** Remove "The EE holds... the pin mapping" — delivered 2026-12-08. Keep: ADR-0007's gates (still the tech lead's and the customers'). Add, if still true at review time: ADR-0002 itself (the hardware ADR document) is still unwritten even though the pin mapping it will record has now been delivered and used in S-131.

## Interfaces touched
None.

## Acceptance criteria
- Section 10's "Not done", "Blocking any deployment" and "Waiting on people" lists no longer say a Postgres CI service is missing, and no longer say the EE has not delivered the pin mapping.
- Section 10 mentions, at the level of detail above, S-112 (Postgres CI) and S-131 (real board overlay, bench-tested) as done.
- No other section of AGENTS.md changes; no rule, hard boundary, team fact or ADR summary is touched.
- The diff is reviewable as a single section-10 edit.

## Test plan
Docs only. Check: read the new section 10 end to end against `docs/stories/README.md` and `gh pr list --state merged`, confirm no claim contradicts a merged PR. `pr-policy` and `ci-gate` must pass.

## Out of scope
Any other AGENTS.md section; the RSD and story cards; `AGENTS.md`'s "Last updated" header date (left for the tech lead, since this story only touches section 10's content, not the document's own metadata, unless the tech lead asks for it in review); any code; any AWS account action.

## Open questions
`[Confirm]` Whether to also bump AGENTS.md's header date/story stamp (currently "28 Nov 2026 (S-099)") to reflect this refresh — left to the tech lead's review rather than decided here.

## PR checklist notes
Branch `feature/S-141-refresh-agents-md` from `origin/develop` (the `chore/` prefix fails `pr-policy`, which only allows `feature`/`bugfix`/`hotfix`/`release`). Title `chore(docs): refresh AGENTS.md section 10 to the state after S-140 (S-141)`. `Closes #296`. All seven checklist items ticked honestly; "Tests added or updated" ticked as the docs-only check above. Co-author prinz-assists only.
