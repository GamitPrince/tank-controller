# S-125: Main Tank Screen

**Story ID:** S-125  
**Goal:** Build the operator's read-only dashboard—a single-page view of one tank showing all Phase 1 signals (level, temperature, equipment status, alarms) with live updates via SSE, stale-data flags, and quality indicators.  
**Phase:** Phase 1 — read-only monitoring, no controls  

## Component(s)

- Dashboard (TypeScript/React SPA, `dashboard/`)
- Backend APIs (read-only: `/v1/devices/{device_id}/latest`, `/v1/tanks/{tank_id}/alarms`)

## Review flags

- One non-author collaborator approval required (prinz-assists, QA lead)
- Not a safety story (EE approval not required)

## Decisions already made

- ADR-0008: TypeScript/React SPA on AWS CDN; Cognito Essentials login; SSE with polling fallback; 80% coverage gate counts all code including screens
- ADR-0004: Level % and volume computed in the cloud; controller send-only
- ADR-0003: Phase 1 signals only; six PT100s shown independently (180° pairs); two levels (radar + pressure raw); seven equipment status (valve/pump/motor/heater); six alarms (HH/LL/pressure/radar/temp/dry-run)
- S-083, S-084, S-086: Stale-data flag (`live`, `stale`, `time-unknown`) on every value; never show stale data as live
- S-082, S-085, S-086: Level % and volume from radar, computed on read with tank's configuration
- S-091, S-094: Alarm history with acknowledgements (advisory only, no device action)
- P1-26 (Figma): designs for layout, colour tokens, touch targets (must be delivered first)

## Files to create or change

**New:**
- `dashboard/src/screens/MainTankScreen.tsx` — main component, composition of TankGraphic, MetricGrid, AlarmBanner
- `dashboard/src/components/TankGraphic.tsx` — SVG schematic from P1-26 designs, animated level indicator
- `dashboard/src/components/MetricTile.tsx` — reusable signal tile (label, value, unit, quality icon, age, liveness colour)
- `dashboard/src/components/TankHeader.tsx` — tank name, breadcrumbs, last updated, connection status
- `dashboard/src/components/AlarmBanner.tsx` — active alarms panel (raised, not acknowledged)
- `dashboard/src/hooks/useLatestData.ts` — SSE + polling fallback hook for `/v1/devices/{device_id}/latest`
- `dashboard/src/hooks/useAlarms.ts` — hook for `/v1/tanks/{tank_id}/alarms`
- `dashboard/src/components/__tests__/MetricTile.test.tsx` — snapshot tests for each quality/liveness state
- `dashboard/src/components/__tests__/TankGraphic.test.tsx` — SVG rendering, level indicator animation
- `dashboard/src/screens/__tests__/MainTankScreen.test.tsx` — integration: data binding, all signals rendered
- `dashboard/src/screens/__tests__/MainTankScreen.integration.test.tsx` — SSE connection lifecycle, reconnect

**Update:**
- `dashboard/src/api/tankapiclient.ts` — add SSE client wrapper (if not in scaffold)
- `dashboard/src/theme/colors.ts` — colour tokens from P1-26 (green, amber, red, grey)
- `dashboard/src/App.tsx` — add route `/tank/:tank_id`
- `dashboard/package.json` — add Vitest, RTL, Recharts (if not in scaffold)
- `dashboard/ci.sh` — lint, type-check, test --coverage (if not in scaffold)

## Interfaces touched

**Endpoints used (read-only):**
- `GET /v1/devices/{device_id}/latest` (S-084, S-086) — each signal's newest value with quality, age, liveness, level %/volume
- `GET /v1/tanks/{tank_id}/alarms` (S-091, S-094) — tank's alarm history, filtered to raised events, with acknowledgements

**Data structures (from backend APIs):**
```typescript
// Latest value for each signal
{
  signal_id: number,
  value: number | string | null,  // null if fault
  unit: string,
  quality: "good" | "failed-sensor" | "out-of-range" | "fault",
  age_ms: number,
  liveness: "live" | "stale" | "time-unknown",
}

// Level-specific
{
  level_pct: number | null,  // 0–100; null if unconfigured
  volume_litres: number | null,
  level_config_at: timestamp,
  ...
}

// Alarm event
{
  event_id: number,
  signal_id: number,
  value: number,
  state: "raised" | "cleared",
  timestamp: unix_ms,
  acknowledged: { sub, role, timestamp, note } | null,
}
```

## Acceptance criteria

1. ✓ **Display reads from all Phase 1 plant signals:**
   - Two levels: radar (%), pressure (raw mA)
   - Six temperatures: upper/middle/lower × A/B, 0–200°C, ±2.0°C accuracy
   - Seven equipment status: inlet/outlet valve, inlet/outlet pump, mixture motor, base/main heater
   - Six alarms: HH/LL level, high/low pressure, low mixture temp, dry-run

2. ✓ **Every signal shows quality and age:**
   - Quality icon (✓ good, ⚠ out-of-range, ✗ failed-sensor, 🔲 fault)
   - Age in seconds ("2 s ago", "35 s ago", "unknown")
   - Value omitted if quality is fault

3. ✓ **Stale-data flag visible:**
   - Green (live) if age < stale threshold (15 s)
   - Grey (stale) if age ≥ 15 s and ≤ 30 s
   - Grey (time-unknown) if device time not synced (boot ID not set)
   - Tile background or border reflects liveness; text colour per P1-22 (colour + text)

4. ✓ **Layout and usability:**
   - Tank graphic (schematic from P1-26 designs) shows product, level indicator, temperature zones
   - Metrics grid: 15 signal tiles, responsive to tablet (768px+)
   - Touch targets: ≥48×48 px (glove-friendly, 50 mm finger at arm's length)
   - Text readable at 50°C ambient (high contrast, no blue-dominant design)

5. ✓ **Live updates:**
   - SSE connection to backend `GET /v1/devices/{device_id}/latest` with event stream
   - Fallback to polling every 5 s if SSE fails (browser fetch with no-cache)
   - Reconnect on network dropout (exponential backoff, max 30 s)
   - Display "Connecting…" and "No data" states; never show stale data as live during disconnection

6. ✓ **Alarms:**
   - Red banner at top: active (raised, not yet acknowledged) alarms
   - Each alarm shows signal name, value, threshold, and timestamp
   - Operator can acknowledge alarm (button, opens modal with optional note) — links to S-093
   - Acknowledged alarms hidden from banner but shown in alarm history (S-091)

7. ✓ **No controls or commands:**
   - Screen is read-only; no buttons to close valves, start pumps, or change setpoints
   - Acknowledge button is for the cloud record only (ADR-0008), not a device command

8. ✓ **Unit tests at ≥80% coverage:**
   - Vitest + React Testing Library
   - Snapshot tests for MetricTile (each quality/liveness combo)
   - Integration test: MainTankScreen mounted with mock `/v1/devices/.../latest` data
   - Hook tests: SSE client, reconnect logic, age formatter
   - No hardcoded API URLs; use environment variable `VITE_BACKEND_URL`

## Test plan (local simulator)

**Unit tests (Vitest + RTL, run in CI):**
1. MetricTile snapshot: 4 quality states × 3 liveness states = 12 snapshots (good/failed/out-of-range/fault × live/stale/time-unknown)
2. TankGraphic: SVG renders, level indicator moves 0–100%
3. MainTankScreen: mount with mock data, all 15 signals rendered, age updates every second
4. useLatestData hook: SSE fallback to polling after timeout, reconnect on network error
5. AlarmBanner: filters to raised alarms, omits acknowledged ones

**Manual Playwright e2e (against real simulator, not counted in 80%):**
1. Navigate to main screen, wait for first SSE data
2. Verify age is recent (<5 s)
3. Mute SSE (block `GET /v1/devices/.../latest` stream)
4. Wait 31 s, verify stale flag appears and colour turns grey
5. Restore SSE, verify stale flag clears within 2 s
6. Check CSV export endpoint (S-127 later)
7. Verify touch targets are ≥48×48 px with browser DevTools
8. Test alarm acknowledge (open modal, type note, click button)
9. Reload page, verify token persisted (Cognito, S-124)

**Bench (optional, Phase 2):**
- Real FRDM device with six PT100s and digital inputs wired
- Verify display matches signal list (`interfaces/signals-v1.yaml`)
- Spot-check accuracy: set PT100 to known temperature, compare ±2.0°C

## Out of scope

- Login UI (S-124, Cognito form)
- Trend view, CSV export (S-127)
- PDF export (S-127, may slip)
- Colour palette definition (S-126, design tokens from P1-26)
- Figma designs (P1-26, must land first)
- Acknowledge UI (S-093, links to backend)
- Alarm settings or threshold editing (S-102, S-103, Phase 2)
- Configuration or commissioning flows
- Multi-tank view or tank list (Phase 2)
- Device claim or QR scanning (S-119)
- Dashboard deployment to AWS (S-115, Terraform S-116)

## Open questions

`[Confirm]` — What is the operator's preferred layout for the six PT100s? Show all six in a 2×3 grid, or summarize as min/max/avg per level? (Plan: show all six independently; comparison is Phase 2).

`[Confirm]` — Should the alarm banner also show cleared alarms for context, or only raised ones? (Plan: raised only; cleared alarms in history view S-091).

`[Confirm]` — Is the 15 s stale threshold acceptable, or should it be configurable per signal from the signal list? (Plan: 15 s hardcoded for Phase 1; configurable in Phase 2).

`[Confirm]` — Does Cognito Essentials support 2FA, or will an upgrade to Cognito Plus be needed for Siemens/Astec? (Blocker: depends on ADR-0007 customer confirmation).

`[Confirm]` — Should the screen auto-refresh the page on role/customer change, or only on token expiry? (Plan: manual refresh; auto-logout on 401).

## PR checklist notes

- [ ] Spec requirements met: all 15 Phase 1 signals shown with quality, age, liveness
- [ ] Live updates work: SSE + polling fallback, reconnect on network error
- [ ] Never show stale data as live: stale flag visible (grey) and liveness tested
- [ ] No controls: read-only screen, no device commands
- [ ] Unit tests pass at ≥80% coverage (Vitest + RTL)
- [ ] MetricTile snapshots for all quality/liveness states
- [ ] MainTankScreen integration test (mock data, all signals render)
- [ ] useLatestData hook tested (SSE fallback, timeout, reconnect)
- [ ] Touch targets ≥48×48 px (checked with DevTools)
- [ ] Text readable at 50°C ambient (high contrast, manual review)
- [ ] No hardcoded URLs; use `VITE_BACKEND_URL` environment variable
- [ ] No secrets, `node_modules`, or build files committed
- [ ] CHANGELOG.md updated
- [ ] AI-written code is readable and reviewed by a human (prinz-assists)
