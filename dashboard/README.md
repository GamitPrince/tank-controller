# Tank-AI dashboard

The Phase 1 read-only monitoring dashboard: a TypeScript/React single-page app (ADR-0008). It is
built and tested against a mock API, independent of the FastAPI backend in `backend/` — real API
wiring is a later story.

## Setup

```bash
npm install
```

## Running it

```bash
npm run dev
```

Opens `http://localhost:5173`. Every reading on screen comes from `src/api/mock.ts`, which
simulates the fixture data in `src/api/fixtures.ts` and never makes a network call. Open the
browser's network tab to confirm: you will see only the Vite dev server's own module requests.

## Tests

```bash
npm test          # watch mode
npm run coverage   # one run, with a coverage report
```

`npm run coverage` writes `coverage/` (HTML and text reports) and `coverage.xml` is produced by
`ci.sh` for the repository's 80%-line coverage gate (`scripts/check_coverage.py`).

## Other scripts

```bash
npm run type-check   # tsc --noEmit, strict mode
npm run lint         # eslint src
npm run build        # production bundle to dist/
npm run preview      # serve the production bundle locally
```

`bash ci.sh` runs the same sequence CI runs: install, type-check, lint, test with coverage, build.

## Layout

```
src/
  api/        mock client, fixture data, the backend's response types
  components/ KPICard, TankSchematic, TrendChart, DigitalInputsGrid,
              SensorHealthPanel, RecentEventsPanel, and the base
              Button/Card/Badge/StatusIndicator
  hooks/      useLatestData, useAlarms — poll the mock client
  layouts/    DashboardLayout, Sidebar, TopBar
  pages/      OverviewPage (built out), LiveMonitoringPage, AlarmsPage,
              LoginPage (placeholders — see "Not built yet" below)
  signals/    the Phase 1 signal catalogue, and the rules that turn a
              reading's quality and liveness into what a screen shows
  theme/      colour, spacing and type tokens; the day/night ThemeContext
  test/       Vitest setup and shared render/fixture helpers
```

See [`src/api/MOCK_API.md`](src/api/MOCK_API.md) for how the mock client works and how to inject a
fault into it.

## Design notes

- **Dark ("night") theme is the default.** A day theme exists and both are held to WCAG AA
  (`src/theme/tokens.test.ts`); toggle with the button in the top bar.
- **Colour is reserved for what is wrong.** A normal reading keeps the panel's own ink; only a
  warning or a fault state is tinted or filled. This is deliberate — see `src/theme/colors.ts`.
- **Colour is never the only carrier.** Every state is also a word (`src/signals/present.ts`), and
  a reading that is not current gets a dashed edge as well as its colour.
- **A failed sensor is flagged and excluded, never silently replaced** — including in the averages
  on the KPI row (`src/signals/summary.ts`).

## Not built yet

`LiveMonitoringPage` and `AlarmsPage`'s detailed views, and real sign-in, are placeholders by
design (out of scope for this story — see `docs/stories/S-127-dashboard-scaffold.md`).
`AlarmsPage` does read the mock alarm history, so it is a working placeholder rather than an empty
one.
