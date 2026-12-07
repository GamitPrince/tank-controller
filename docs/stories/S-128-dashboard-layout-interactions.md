# S-128: Dashboard Layout and Interactions

**Story ID:** S-128  
**Goal:** Build the Tank-AI dashboard layout and core interactions from the Figma prototype (P1-26). Implement two-column layout (sidebar navigation + main content), tank grid with live sensor data polling, individual tank panels with gauges, and stale-data indicators. All Phase 1 scope, read-only monitoring only.  
**Phase:** Phase 1 — read-only monitoring, no controls or actuation

## Component(s)

- Dashboard (TypeScript/React SPA, `dashboard/`)
- Layout and navigation components
- Tank cards and sensor display

## Review flags

- One non-author collaborator approval required (prinz-assists, QA lead)
- Not a safety story (EE approval not required)

## Decisions already made

- ADR-0008: TypeScript/React SPA; 80% coverage gate counts all code including screens
- S-127 scaffold complete: Vite, Vitest, RTL, mock API, design tokens in place
- P1-26 Figma designs in `Dark Theme/` and `Light Theme/` folders
- ISA-101 colour scheme: grey page/panel grounds (#363d38), colour only on alarm badges (green/orange/red)
- Phase 1 signals: 6 temps, 2 levels, 7 equipment status, 6 alarms (from `interfaces/signals-v1.yaml`)
- Stale data flagged by liveness state: "live", "stale", "time-unknown"

## Files to create or change

**New:**
- `dashboard/src/layouts/DashboardLayout.tsx` — two-column layout (sidebar + main content area)
- `dashboard/src/components/SidebarNav.tsx` — navigation menu (Operations, Settings) without page reload
- `dashboard/src/pages/OperationsView.tsx` — tank grid showing level (%), temperature, alarms, last updated
- `dashboard/src/components/TankPanel.tsx` — individual tank card with gauge/badge styling, stale-data border
- `dashboard/src/hooks/useSensorData.ts` — polling hook for mock API, 1 s updates
- `dashboard/src/pages/SettingsView.tsx` — placeholder (read-only settings panel for Phase 1, tank names and limits only)
- `dashboard/src/theme/isabelFont.ts` — ISA-101 typography/colour tokens (greys, alert colours)
- `dashboard/src/components/StatusBadge.tsx` — alarm badge (green=ok, orange=warning, red=fault, grey=unknown)
- `dashboard/src/components/GaugeWidget.tsx` — simple gauge for temperature/level display
- `dashboard/src/test/fixtures/mockTankData.ts` — mock tank and sensor data with stale states

**Update:**
- `dashboard/src/App.tsx` — route OperationsView (default) and SettingsView
- `dashboard/src/main.tsx` — entry point (use DashboardLayout as root)
- `dashboard/src/api/types.ts` — add TankData, SensorReading types
- `dashboard/src/api/mock.ts` — mock `/v1/tanks` endpoint (tank list with device_id)
- `dashboard/vite.config.ts` — ensure dev server HMR works for layout changes
- `dashboard/tailwind.config.js` — add ISA-101 grey palette (#363d38, #4a5047, etc.)
- `CHANGELOG.md` — document layout and interactions build
- Root `.gitignore` — ensure `dashboard/.env.local` is ignored

## Interfaces touched

**Mock APIs:**

```typescript
// Mock /v1/tanks response (new)
{
  tanks: [
    {
      tank_id: number,
      tank_name: string,
      device_id: string,
      plant_id: number,
    }
  ]
}

// Mock /v1/devices/{device_id}/latest response (from S-127)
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

// Mock /v1/tanks/{tank_id}/alarms response (from S-127)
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

1. ✓ **Two-column layout (DashboardLayout.tsx):**
   - Left sidebar (170 px fixed width) with top logo, navigation menu (Operations, Settings)
   - Right main content area (responsive, flex-grow)
   - Grey backgrounds: page #1a1f1a, panels #363d38
   - Navigation via SidebarNav: click Operation or Settings → swap view without page reload
   - Responsive at 768 px: sidebar collapses to icons only or drawer on mobile

2. ✓ **SidebarNav component:**
   - Two menu items: "Operations" (default), "Settings"
   - Active state highlighted (lighter grey or underline)
   - User menu placeholder (avatar + dropdown, no-op in Phase 1)
   - Logo at top (Tank-AI text or icon)

3. ✓ **OperationsView (tank grid):**
   - Displays one TankPanel per tank from mock `/v1/tanks` endpoint
   - Grid layout: 2–4 columns (responsive, 300 px min card width)
   - Each TankPanel shows: tank name, device level (%), avg temperature, active alarm count, last updated timestamp
   - Stale-data indicator: dashed border or "unavailable" label if liveness = "stale" or "time-unknown"
   - Click tank → detail view (Phase 2; no-op for Phase 1)

4. ✓ **TankPanel component:**
   - White/light-grey card (or dark grey in dark theme, never white in light theme per ISA-101)
   - Tank name as card title
   - Four metrics displayed:
     - Level % (gauge or big number, green if 0–90%, orange if 90–100%, red if >100% or fault)
     - Avg temperature (across six PT100s, formatted with unit °C)
     - Alarm count badge (red if any raised, green if all clear, grey if no data)
     - "Last updated" timestamp (e.g., "30 s ago", "1 m 20 s ago")
   - Stale-data border: dashed 2 px border if liveness not "live"
   - Status dots: green/orange/red/grey per Phase 1 signal health
   - No interactivity (Phase 1 is read-only)

5. ✓ **useSensorData hook:**
   - `useSensorData(deviceId)` returns { loading, error, data, lastUpdate }
   - Calls mock `/v1/devices/{device_id}/latest` on mount and every 1 s
   - Tracks last update timestamp (server-side timestamp from response)
   - Handles liveness states: "live" (normal), "stale" (>30 s old), "time-unknown" (clock not synced)
   - Fault injection support: `setQuality(signal_id, state)` for testing

6. ✓ **SettingsView (placeholder):**
   - Read-only panel showing tank list with names, device IDs
   - Placeholder for Phase 2: thresholds, alert settings, timezone
   - No edit controls in Phase 1 (all read-only)

7. ✓ **StatusBadge component:**
   - Alarm count badge: displays number, background colour per state
   - Colours: green (#27ae60) if 0 alarms, orange (#f39c12) if 1–3 raised, red (#e74c3c) if >3 raised, grey (#7f8c8d) if no data
   - Text: white, centered, 12 px font

8. ✓ **GaugeWidget component (optional, nice-to-have):**
   - Simple circular gauge for level % (0–100%)
   - Colour transitions: green (0–70%), amber (70–90%), red (90–100%)
   - Center label with % text
   - SVG or Canvas-based, no external library dependency

9. ✓ **Stale-data handling:**
   - TankPanel border style: solid (#4a5047) if live, dashed (#7f8c8d) if stale/time-unknown
   - Overlay or opacity reduction on stale cards (optional, check Figma)
   - Timestamp shows age: "30 s ago", "2 m ago", "time unknown" (not synced)

10. ✓ **Unit tests at ≥80% coverage:**
    - DashboardLayout: renders sidebar and main content
    - SidebarNav: navigation items render, active state toggles
    - OperationsView: tank grid renders, calls useSensorData per tank
    - TankPanel: displays metrics, stale-data border applied, alarm badge colour correct
    - useSensorData: polling works, liveness states handled, error state displayed
    - SettingsView: placeholder renders without errors
    - StatusBadge: colours and counts correct per alarm state
    - GaugeWidget: gauge renders, % value displayed, colour transitions correct
    - Responsive layout: Vitest snapshot tests at 1024 px and 768 px widths

11. ✓ **Dev server testing:**
    - `npm run dev` starts at `http://localhost:5173`
    - Operations view loads with 2–3 mock tanks, each showing metrics
    - Sidebar navigation: click Settings → SettingsView loads, click Operations → back to grid
    - Stale-data test: mock API returns liveness="stale" → TankPanel shows dashed border
    - Responsive: browser DevTools 768 px width → sidebar icons only or drawer
    - No real backend API calls (mock client only)

## Test plan (local development)

**Unit tests (Vitest + RTL):**
1. DashboardLayout renders two-column structure (sidebar + main)
2. SidebarNav: Operations item active by default, Settings item selectable
3. OperationsView: fetches tank list, renders one TankPanel per tank
4. TankPanel: displays level %, temperature, alarm count, timestamp
5. TankPanel: stale-data border (dashed) when liveness != "live"
6. useSensorData: calls API on mount, polls every 1 s, handles errors
7. StatusBadge: green/orange/red colours per alarm count
8. GaugeWidget: renders gauge, % value visible, correct colour per range
9. SettingsView: renders tank list in read-only table
10. Layout responsive at 1024 px and 768 px: snapshot tests

**Manual dev server test:**
1. `npm run dev` → OperationsView loads with mock tanks
2. All TankPanels show level %, avg temp, alarm count, "last updated" timestamp
3. Wait 2 s: timestamps increment ("30 s ago" → "31 s ago"), mock API polls every 1 s
4. Click "Settings" in sidebar → SettingsView loads, tank list visible
5. Click "Operations" → back to grid
6. DevTools: Network tab shows only mock API calls (no backend URLs)
7. Console: no errors or React warnings
8. Browser 768 px width: sidebar collapses or drawer appears, main content still readable
9. Inject liveness="stale": TankPanel border becomes dashed, opacity reduced or "unavailable" label visible

**Mock fixture validation:**
1. Verify 2–3 mock tanks in `/v1/tanks` fixture (Tank A, Tank B, Tank C with device IDs)
2. Verify `/v1/devices/{device_id}/latest` returns all Phase 1 signals with liveness states
3. Verify alarm fixture: at least one tank with raised alarm (badge shows red count)
4. Verify stale state: inject liveness="stale" into fixture, TankPanel renders dashed border
5. Verify temperature avg: six PT100 signals averaged correctly

## Out of scope

- Real backend APIs (Cognito login, real device endpoints) — deferred to backend integration
- Detail view (click tank → drill-down panel) — deferred to Phase 2
- Trends, charts, sensor health details — deferred to follow-up stories
- Dashboard customization (reorder cards, add/remove tanks) — deferred to Phase 2
- Mobile app — Phase 2+
- Deployment to cloud

## Open questions

`[Confirm]` — Should stale-data cards be dimmed (opacity 0.6) or just show dashed border? (Plan: dashed border + "unavailable" label per ISA-101.)

`[Confirm]` — Tank card click behaviour in Phase 1? (Plan: no-op / disabled in Phase 1; detail view deferred to Phase 2.)

`[Confirm]` — Should Settings show editable thresholds in Phase 1, or truly read-only? (Plan: read-only; thresholds deferred.)

## PR checklist notes

- [ ] DashboardLayout two-column structure renders correctly
- [ ] SidebarNav: Operations and Settings selectable, active state highlighted
- [ ] OperationsView: tank grid displays with mock data
- [ ] TankPanel: level %, temperature, alarm count, timestamp displayed
- [ ] TankPanel: stale-data border (dashed) when liveness not "live"
- [ ] useSensorData: polling works every 1 s, liveness states handled
- [ ] StatusBadge: colours correct (green/orange/red/grey per alarm count)
- [ ] GaugeWidget: renders with % value and colour per range
- [ ] SettingsView: placeholder read-only view renders
- [ ] Unit tests ≥80% coverage (layout, nav, views, hooks, components)
- [ ] Dev server: no errors, mock API only, responsive at 768 px
- [ ] No real backend API calls in Phase 1
- [ ] README updated with layout and dev instructions
- [ ] No secrets, `node_modules`, or build files committed
- [ ] CHANGELOG.md updated
- [ ] AI-written code is readable and reviewed by a human (prinz-assists)
