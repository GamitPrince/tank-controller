# S-146: Upgrade ESLint and typescript-eslint to clear npm vulnerabilities

**Goal:** Upgrade the ESLint and @typescript-eslint stack in `dashboard/package.json` from 6.x/8.x to 10.x/8.75+, clearing 5 moderate (glob ReDoS) and 6 high (minimatch ReDoS) vulnerabilities. Test suite remains green; no code change required.

**Phase check:** Phase 1. This is a devDependency-only upgrade; no production code path is affected. No safety, control or new sensor work.

**Component(s):** Dashboard (`dashboard/package.json`, `dashboard/ci.sh`).

**Review flags:** One non-author collaborator approval required. No safety label needed.

**Decisions already made:** None; this is a new decision driven by Dependabot findings.

**Files to create or change:**
- `dashboard/package.json` — update `eslint`, `@typescript-eslint/eslint-plugin`, `@typescript-eslint/parser` to major versions 10.x and 8.75+, clearing the glob and minimatch ReDoS chain
- `dashboard/ci.sh` — verify no other commands need adjustment for the new major versions
- `CHANGELOG.md` — add entry under `### Changed` documenting the ESLint major-version upgrade
- `PROJECT-STATUS.md` — remove the six high and five moderate findings from "Known defects and alerts" section 4
- `docs/stories/README.md` — add this story's row (S-146, In progress)

**Interfaces touched:** None. No API, no signal list, no CBOR schema change.

**Acceptance criteria:**
1. `eslint` and all `@typescript-eslint/*` packages upgraded to versions that satisfy `npm audit fix --force` with no ReDoS vulnerabilities remaining
2. `npm audit` after upgrade shows no vulnerabilities (or only pre-existing unrelated ones)
3. All 276 dashboard tests pass, `npm run lint` and `npm run typecheck` pass, `npm run build` succeeds
4. Coverage remains ≥80% (98.89% from S-145)
5. `PROJECT-STATUS.md` updated: "Known defects and alerts" section no longer lists the 11 npm vulnerabilities; breaking-change fix applied; all vulnerabilities cleared
6. CHANGELOG and README rows added

**Test plan:** 
- Run `npm install` in `dashboard/` and verify no peer-dependency or resolution warnings
- Run `npm run test`, `npm run lint`, `npm run typecheck`, `npm run build` — all pass
- Run `npm audit` and confirm exit code 0 (no vulnerabilities)
- Local dashboard build and smoke test: `npm run preview` and visit `http://localhost:4173` to verify UI renders

**Out of scope:**
- Upgrading backend dependencies (backend has its own toolchain)
- Upgrading any production dependencies
- Renaming or refactoring ESLint configuration files
- Changes to Vitest or Vite versions (independent, already at latest from S-145)

**Open questions / [Confirm]:**
- [Confirm] Is `npm audit fix --force` acceptable, or should we pin to exact versions matching the audit output? (Recommended: allow `npm audit fix --force` for the initial pass, then lock after verification.)

**PR checklist notes:**
- Closes #307 (this story)
- Title: `chore(dashboard): upgrade ESLint to 10.x and @typescript-eslint to 8.75+ (S-146)`
- Branch: `feature/S-146-upgrade-eslint` from `origin/develop`
- All 7 checklist items tick honestly: no safety label needed, tests pass, deps updated, CHANGELOG + status files updated, no hardcoded secrets
- Co-author `prinz-assists`; no Claude co-author
