# S-138: Wire the dashboard screens to the selected client

- Story ID: S-138 (issue #289).
- Epic: E5, Phase 1 dashboard. Points: 2. Priority: Should. Component: dashboard (`dashboard/`). Review flag: one collaborator other than the author (prinz-assists, QA owner). Not a safety path; `.github/`, `interfaces/` and `backend/` are not touched; no migration; no new dependency.
- Split from S-137 by the tech lead on 8 Dec 2026 (S-137's spec, "Split"). The scope and the `[Confirm]` answers are S-137's, approved the same day; this story carries the part that touches screens. Built on S-137's branch (stacked PR, AGENTS.md section 3).

## Goal
Make the screens read whichever client `VITE_API_MODE` selects (S-137), so `http` mode shows the local backend's data, and make sure nothing on screen is fixture data or stale data presented as live.

## Phase check
Phase 1, read-only monitoring. Only reads are wired; no screen gains a control, and nothing reaches a device or the broker (AGENTS.md section 1, ADR-0008 decision 5). Local only: no sign-in UI, no AWS, no deployment.

## Component(s)
Dashboard: `src/api/`, `src/hooks/`, `src/layouts/DashboardLayout.tsx`, `src/pages/OverviewPage.tsx`, `src/pages/AlarmsPage.tsx`, `src/components/RecentEventsPanel.tsx`, `src/signals/`, `src/types/index.ts`.

## Review flags
One collaborator other than the author. No EE review, no `safety` label, no interfaces review.

## Decisions already made
- S-137 spec and its approved `[Confirm]` answers 3 to 7: `cannot-evaluate` is a standing alarm state, never cleared (4); sensor health and recent events are derived from the readings and alarms, never fixtures (5); the trend in `http` mode serves 1H and 6H and says why 24H and 7D are missing (6); `getTrend(tankId, range)` joins `TankApiClient` (7).
- ADR-0008 decision 5: polling (no SSE on the backend yet). AGENTS.md section 7: never show stale data as live.

## Files to create or change
- `src/api/types.ts`: `getTrend` on `TankApiClient`. `src/api/mock.ts`: `getTrend(tankId, range)` async. `src/api/http.ts`: `HttpClient` alias kept for the tests.
- `src/hooks/useLatestData.ts`, `useAlarms.ts`: default client `apiClient`, poll interval `apiConfig.pollIntervalMs`. `useAlarms.ts`: `raisedAlarms` judges each alarm (threshold) by its newest event; `alarmBadge` names each state.
- `src/hooks/useTrend.ts` (new).
- `src/signals/derive.ts` (new): `sensorHealthFrom(latest)`, `recentEventsFrom(alarms)`.
- `src/layouts/DashboardLayout.tsx`: plants from `apiConfig`. `src/pages/OverviewPage.tsx`: trend from `useTrend`, panels from `derive.ts`, a line saying why a trend is missing. `src/pages/AlarmsPage.tsx`: badge from `alarmBadge`. `src/components/RecentEventsPanel.tsx`, `src/types/index.ts`: the `alarm_unknown` event kind.
- Tests: `hooks.test.ts`, `derive.test.ts` (new), `pages.test.tsx`, `mock.test.ts`.
- `dashboard/README.md`, `src/api/MOCK_API.md`, `CHANGELOG.md`, `docs/stories/README.md`.

## Interfaces touched
None. Screens read `src/api/types.ts`; the backend routes are S-137's.

## Acceptance criteria
1. With `VITE_API_MODE` unset or `mock`, every screen works as before on the mock, except the two derived panels (criterion 4).
2. With `http`, the header offers the one configured tank, and the latest values, alarms and trend come from the HTTP client; the latest values are polled at `VITE_POLL_INTERVAL_MS` (default 5 s).
3. A raised alarm later cleared is not counted as active; a `cannot-evaluate` alarm is counted as standing and shown as "Cannot evaluate", never "Cleared".
4. Sensor health counts a signal healthy only when good and live; recent events list the newest alarm events. Neither panel shows fixture data.
5. When the trend cannot be fetched (24H/7D in `http` mode, or any error), the overview says so and the chart has no points from another range or tank.
6. A failed poll keeps the last value with its error shown, as before; "last updated" is the newest scan's time, never the server's clock.
7. `dashboard/ci.sh` passes with ≥ 80% line coverage.

## Test plan
Vitest on the mock and on injected clients: `useTrend` (range change, error clears points, non-error rejection), `raisedAlarms` (newest event per threshold, cannot-evaluate standing), `alarmBadge`, `derive.ts` (every health case, event order, reasons, the cap), the overview's trend-error line. Manual and not counted: `http` mode against the local backend and simulator, recorded in the PR.

## Out of scope
Everything S-137 lists as out of scope; any further screen change; a tank picker fed by the backend.

## Open questions
None; S-137's `[Confirm]` answers apply.

## PR checklist notes
Branch `feature/S-138-dashboard-screen-wiring`, stacked on `feature/S-137-dashboard-api-client`; after S-137 is squash-merged, merge `develop` into this branch before review (no rebase, no force-push). Title `feat(dashboard): wire the screens to the selected API client (S-138)`. `Closes #289`. Co-author prinz-assists.
