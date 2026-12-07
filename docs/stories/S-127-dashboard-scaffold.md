# S-127: Dashboard Scaffold

**Story ID:** S-127  
**Goal:** Set up the Tank-AI dashboard as an independent TypeScript/React SPA with mock APIs, build tooling, testing framework, design token structure, and routing. Frontend development proceeds without backend dependency; real API client swapped in later (S-XXX: Backend integration).  
**Phase:** Phase 1 — read-only monitoring, independent frontend  

## Component(s)

- Dashboard (TypeScript/React SPA, `dashboard/`)
- Build system (Vite, Vitest, RTL)
- Mock API layer (`dashboard/src/api/mock.ts`)

## Review flags

- One non-author collaborator approval required (prinz-assists, QA lead)
- Not a safety story (EE approval not required)

## Decisions already made

- ADR-0008: TypeScript/React SPA; 80% coverage gate counts all code including screens
- Backend is feature-complete (S-084, S-086, S-091, etc.); real APIs exist but not wired yet
- P1-26 (Figma designs) in `Dark Theme/` and `Light Theme/` folders
- Frontend decoupled from backend: mock data first, real API later
- Phase 1 signals: 6 temps, 2 levels, 7 equipment status, 6 alarms (from `interfaces/signals-v1.yaml`)

## Files to create or change

**New:**
- `dashboard/package.json` — TypeScript, React 18+, Vite, Vitest, RTL, Tailwind/Emotion, Recharts
- `dashboard/vite.config.ts` — build, preview, test config
- `dashboard/vitest.config.ts` — Vitest + RTL setup, coverage config (80% gate)
- `dashboard/tsconfig.json` — strict TypeScript
- `dashboard/.eslintrc.json` — linting rules
- `dashboard/ci.sh` — lint, type-check, test --coverage, check-coverage (from `scripts/check_coverage.py`)
- `dashboard/tailwind.config.js` or `dashboard/src/theme/theme.ts` — design token configuration
- `dashboard/src/main.tsx` — React entry point
- `dashboard/src/App.tsx` — root component, routing setup
- `dashboard/src/api/mock.ts` — mock API client, fixture data for all Phase 1 signals
- `dashboard/src/api/types.ts` — TypeScript types matching backend API (from OpenAPI spec or manually defined)
- `dashboard/src/hooks/useLatestData.ts` — SSE + polling hook (mock client, no real network)
- `dashboard/src/hooks/useAlarms.ts` — alarms hook (mock)
- `dashboard/src/theme/colors.ts` — colour tokens (from P1-26 designs: green, amber, red, grey)
- `dashboard/src/theme/spacing.ts` — spacing tokens
- `dashboard/src/theme/typography.ts` — font sizes, weights
- `dashboard/src/types/index.ts` — reusable TypeScript types
- `dashboard/src/layouts/DashboardLayout.tsx` — left sidebar, top bar, main content area (from reference)
- `dashboard/src/layouts/Sidebar.tsx` — navigation menu (Overview, Live Monitoring, Alarms & Events)
- `dashboard/src/layouts/TopBar.tsx` — Tank-AI logo, Plant/Tank dropdowns, Live status, theme toggle
- `dashboard/src/pages/OverviewPage.tsx` — main dashboard (KPI cards, tank schematic, trends, sensor health, digital inputs, recent events)
- `dashboard/src/pages/LiveMonitoringPage.tsx` — placeholder (live sensor data detailed view)
- `dashboard/src/pages/AlarmsPage.tsx` — placeholder (alarm list and history)
- `dashboard/src/pages/LoginPage.tsx` — placeholder login (no real Cognito yet)
- `dashboard/src/components/KPICard.tsx` — reusable KPI card (value, label, status badge, mini chart)
- `dashboard/src/components/TankSchematic.tsx` — tank visualization with all 6 temps, 2 levels, level %, status
- `dashboard/src/components/TrendChart.tsx` — trend chart with time range selector (1H/6H/24H/7D)
- `dashboard/src/components/DigitalInputsGrid.tsx` — 16 channels grid with status colours (active, inactive, fault, unknown)
- `dashboard/src/components/SensorHealthPanel.tsx` — sensor health counts (Temperature, Level Transmitters, Switches)
- `dashboard/src/components/RecentEventsPanel.tsx` — event log with timestamps
- `dashboard/src/components/Button.tsx` — base button component
- `dashboard/src/components/Card.tsx` — base card component
- `dashboard/src/components/Badge.tsx` — status badge (Normal, Healthy, All clear, etc.)
- `dashboard/src/components/StatusIndicator.tsx` — green/orange/grey dot indicator
- `dashboard/src/test/setup.ts` — Vitest global setup (mocks, fixtures)
- `dashboard/test/fixtures/` — mock data fixtures (readings, alarms, sensor health, etc.)
- `.gitignore` — `node_modules`, `dist/`, `.env.local`, etc.
- `README.md` — setup and dev instructions

**Update:**
- Root `.gitignore` — add `dashboard/node_modules`, `dashboard/dist`
- `CHANGELOG.md` — document scaffold creation

## Interfaces touched

**No real backend APIs yet.** This story defines mock interfaces that match backend contracts (from S-084, S-086, S-091):

```typescript
// Mock /v1/devices/{device_id}/latest response
{
  device_id: string,
  timestamp_unix_ms: number,
  signals: {
    [signal_id: number]: {
      value: number | string | null,
      quality: "good" | "failed-sensor" | "out-of-range" | "fault",
      age_ms: number,
      liveness: "live" | "stale" | "time-unknown",
      unit: string,
    }
  },
  level: {
    level_pct: number | null,
    volume_litres: number | null,
  }
}

// Mock /v1/tanks/{tank_id}/alarms response
{
  alarms: [
    {
      event_id: number,
      signal_id: number,
      value: number,
      state: "raised" | "cleared",
      timestamp_unix_ms: number,
      acknowledged: { sub, role, timestamp_unix_ms, note } | null,
    }
  ],
  more: boolean,
}
```

## Acceptance criteria

1. ✓ **Project structure created:**
   - `dashboard/` with `src/` (layouts, pages, components, hooks, theme, api), `tests/`, `public/`, `dist/` (on build)
   - Standard Vite + React layout
   - TypeScript strict mode

2. ✓ **Dashboard layout (from reference):**
   - **Left sidebar:** Navigation (Overview, Live Monitoring, Alarms & Events) + user menu
   - **Top bar:** Tank-AI logo, Plant/Tank dropdowns, Live status indicator, Last updated, Theme toggle (light/dark)
   - **Main area:** Responsive grid layout for OverviewPage
   - **OverviewPage components:**
     - Four KPI cards: Tank Level (%), Avg Temperature, Sensors count, Active Alarms
     - Tank schematic: Shows all 6 temps (TE Upper A/B, Middle A/B, Bottom A/B), 2 levels (radar %, pressure %), level %, with green status dots
     - Trend chart: Temperature over 1H/6H/24H/7D with multi-line series (Side A, Side B)
     - Sensor health panel: Counts of healthy Temperature Sensors, Level Transmitters, Level Switches
     - Digital inputs grid: 16 channels (D1–D16) with status colours (green=active, light green=inactive, orange=fault, grey=unknown)
     - Recent events panel: Timestamped event log (sensor updates, alarms, etc.)

3. ✓ **Build tooling configured:**
   - Vite for dev server and build
   - Vitest + React Testing Library for testing
   - ESLint + Prettier for code quality
   - `ci.sh` runs lint, type-check, test --coverage
   - Coverage gate: 80% lines, enforced by `scripts/check_coverage.py`

4. ✓ **Mock API client:**
   - `dashboard/src/api/mock.ts` exports `createMockClient()`
   - Endpoints: `GET /v1/devices/{device_id}/latest`, `GET /v1/tanks/{tank_id}/alarms`
   - Fixture data simulates all Phase 1 signals with varying quality/liveness states
   - SSE-like polling (200 ms updates) to simulate live data
   - Fault injection: methods to trigger quality changes (stale, failed-sensor, out-of-range)

5. ✓ **Hooks for mock data:**
   - `useLatestData(deviceId)` — returns latest signal values, updates every 200 ms (mock)
   - `useAlarms(tankId)` — returns alarm list
   - Both use mock client, no real HTTP calls

6. ✓ **Routing structure:**
   - `/` → OverviewPage (main dashboard with all reference components)
   - `/live-monitoring` → LiveMonitoringPage (placeholder)
   - `/alarms` → AlarmsPage (placeholder)
   - `/login` → LoginPage (placeholder, no real Cognito)
   - Navigation via Sidebar

7. ✓ **Design system foundation:**
   - Colour tokens from P1-26 (green for healthy/active, amber for warning, red for fault, grey for inactive/unknown)
   - Spacing scale (px, rem units)
   - Typography (font sizes, weights, line heights)
   - Base components: Button, Card, Badge, StatusIndicator
   - Tailwind config OR CSS-in-JS theme (consistent with S-126 decision)
   - Dark theme as default (reference design)

8. ✓ **Reusable components built:**
   - KPICard: value, label, status badge, optional mini chart
   - TankSchematic: 6 temps, 2 levels, level %, status dots
   - TrendChart: multi-line chart, time range selector
   - DigitalInputsGrid: 16 channels, status colours
   - SensorHealthPanel: counts with expand capability
   - RecentEventsPanel: scrollable event list
   - StatusIndicator: green/orange/grey dot
   - Badge: status labels (Normal, Healthy, All clear, Fault)

9. ✓ **Unit tests at ≥80% coverage:**
   - Vitest for all components and hooks
   - RTL for component rendering
   - Snapshot tests for KPICard, TankSchematic, etc.
   - Mock fixture tests (verify data shapes)
   - Setup file configures MSW or inline mocks
   - CI runs on every PR

10. ✓ **Documentation:**
    - `README.md`: dev setup, running the app, running tests, coverage
    - `dashboard/src/api/MOCK_API.md`: how mock client works, fixture structure
    - Component storybook or inline JSDoc comments

## Test plan (local development)

**Unit tests (Vitest + RTL, run in CI and locally):**
1. App renders without crashing
2. Routing: navigate between Overview, Live Monitoring, Alarms via Sidebar
3. OverviewPage: all reference components render (KPI cards, tank schematic, trends, sensor health, digital inputs, events)
4. KPICard: displays value, label, status badge, responds to data changes
5. TankSchematic: renders tank with 6 temps, 2 levels, level %, status dots
6. TrendChart: renders multi-line chart, time range buttons work
7. DigitalInputsGrid: 16 channels displayed, status colours correct (green/light green/orange/grey)
8. SensorHealthPanel: counts displayed with expand capability
9. RecentEventsPanel: events listed with timestamps
10. useLatestData hook: returns fixture data, updates every 200 ms
11. useAlarms hook: returns alarm list with raised/cleared/acknowledged states
12. TopBar: Plant/Tank dropdowns selectable, Live status indicator shows, theme toggle works
13. Base components: Button, Card, Badge, StatusIndicator render with props

**Manual dev server test:**
1. `npm run dev` starts server at `http://localhost:5173`
2. OverviewPage loads with mock data: KPI cards show values, tank schematic displays, trends chart renders
3. Navigate via Sidebar: Live Monitoring page loads, Alarms page loads, pages swap correctly
4. Open browser DevTools Network: no backend API calls (mock client only); all data from `src/api/mock.ts`
5. Console: no errors or warnings
6. Wait 5 seconds: data updates (mock client polling at 200 ms intervals); age timestamps increase
7. Theme toggle: switches between light/dark, colours adapt (text contrast verified)

**Mock fixture validation:**
1. Verify fixture data matches Phase 1 signal list (`interfaces/signals-v1.yaml`): 6 temps, 2 levels, 7 equipment status, 6 alarms
2. Check all 15 signals present in mock `/v1/devices/.../latest` with quality, age, liveness
3. Verify sensor health fixture: Temperature Sensors (6), Level Transmitters (2), Level Switches (2)
4. Verify alarm fixture: at least one raised, one cleared, one acknowledged event
5. Verify digital inputs fixture: 16 channels (D1–D16) with mixed active/inactive/fault/unknown states
6. Verify recent events fixture: at least 5 timestamped events (sensor updates, alarms, etc.)

## Out of scope

- Real backend APIs (Cognito, `/v1/devices/{device_id}/latest`, etc.) — deferred to backend integration story
- Component UI for signals (main tank screen, metric tiles, etc.) — deferred to S-XXX component stories
- Design system implementation (colours, typography applied to pages) — deferred to S-XXX component stories
- Deployment or cloud infrastructure
- E2E tests (Playwright) — deferred to component stories

## Open questions

`[Confirm]` — Use Tailwind CSS or CSS-in-JS (Emotion/styled-components) for styling? (Plan: match S-125/S-126 decision; likely Tailwind for simplicity.)

`[Confirm]` — Should mock API delay responses (artificial latency) to simulate network, or return instantly? (Plan: instant for now; add latency in Phase 2 if needed.)

`[Confirm]` — Include mock login flow, or skip it and go straight to TankPage? (Plan: placeholder LoginPage; real Cognito deferred.)

`[Confirm]` — Generate TypeScript types from backend OpenAPI spec, or define manually? (Plan: manual types in this story; OpenAPI generation deferred.)

## PR checklist notes

- [ ] Project structure created with standard layout
- [ ] Vite, Vitest, RTL, ESLint, Prettier configured
- [ ] `ci.sh` runs successfully: lint, type-check, test --coverage
- [ ] Coverage gate: 80% lines, enforced
- [ ] Mock API client: fixture data for all 15 Phase 1 signals
- [ ] Hooks: useLatestData, useAlarms return mock data
- [ ] Routing: 3 pages (Tank, Trends, Login) accessible
- [ ] Base components: Button, Card, Layout render
- [ ] Unit tests ≥80% coverage
- [ ] No real backend API calls (dev server shows mock traffic only)
- [ ] README.md documents setup, dev, test, coverage
- [ ] No secrets, `node_modules`, or build files committed
- [ ] CHANGELOG.md updated
- [ ] AI-written code is readable and reviewed by a human (prinz-assists)
