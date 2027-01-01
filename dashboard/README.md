# Tank-AI dashboard

The Phase 1 read-only monitoring dashboard: a TypeScript/React single-page app (ADR-0008). By
default it runs on a mock API, independent of the FastAPI backend in `backend/`; set
`VITE_API_MODE=http` to read the local backend instead (S-137, below). Tests always use the mock.

## Setup

```bash
npm ci
```

This installs exactly what `package-lock.json` says. To change a package, use `npm install` and commit
`package.json` and `package-lock.json` together.

## Running it

```bash
npm run dev
```

Opens `http://localhost:5173`. Every reading on screen comes from `src/api/mock.ts`, which
simulates the fixture data in `src/api/fixtures.ts` and never makes a network call. Open the
browser's network tab to confirm: you will see only the Vite dev server's own module requests.

### Against the local backend (S-137)

Copy `env.example` to `.env.local` (ignored by Git) and set `VITE_API_MODE=http`, `VITE_API_TOKEN`,
`VITE_TANK_ID` and `VITE_DEVICE_ID`. `npm run dev` then sends `/v1` requests through Vite's proxy to
`VITE_API_PROXY_TARGET` (default `http://127.0.0.1:8000`), since the backend has no CORS rule. The
client (`src/api/http.ts`) only issues `GET` to the three read routes — latest values, alarm history
and per-minute readings — and adapts their shapes in `src/api/adapt.ts`. A missing setting stops
the app; it never falls back to fixtures.

The token must be an access token the local backend accepts: the backend checks it against
`TANKAPI_AUTH_ISSUER`, `TANKAPI_AUTH_CLIENT_ID` and a local `TANKAPI_AUTH_JWKS_FILE` (S-075), so
sign one with the matching local key. **A `VITE_` variable is compiled into the bundle**: use a
token only on your own machine. `npm run build` refuses to run with a token or in `http` mode.

### For test and live: `login` mode (S-204)

`VITE_API_MODE=login` is for the finished build. One build works in both environments, because what
differs comes from `/config.json` beside the page: the numbers of the user pool and its client, the
tank and its device. `config.example.json` shows the fields. To try it, copy it to
`public/config.json`, which Git ignores. If the file is missing or wrong, the page says "The
dashboard is not set up" and shows nothing else.

In this mode `src/auth/SessionGate.tsx` stands around all pages (S-212). Without a login it shows the
sign-in screen and removes the pages with everything they held. The screens only draw the state of
`src/auth/session.ts`, and all their texts are in `src/auth/texts.ts`. **The mode is not in use yet:**
only email and password have a screen so far. The plan is
[`docs/stories/S-204-login-page.md`](../docs/stories/S-204-login-page.md).

`src/api/http.ts` asks a token source (`tokens.ts`) before every request. After a 401 it renews the
token once and repeats the request once; refused again, the login is over. A 403 never ends it.

In `http` mode the header offers only the configured tank (the backend has no tank list yet), the
latest values are polled every 5 s (`VITE_POLL_INTERVAL_MS`), and the trend shows 1H and 6H; 24H
and 7D say "Not available yet" until the per-minute endpoint can filter by signal.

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
  api/        the client switch (client.ts), the real HTTP client and its
              adapters (http.ts, adapt.ts, errors.ts), the mock client and
              fixture data, and the response types the screens read
  auth/       the login: cognito.ts, the only file that knows the sign-in library;
              session.ts, the state for the screens and the token for the
              requests; claims.ts, role and customer from the token;
              SessionGate.tsx, which shows the pages only to somebody signed
              in; texts.ts, every sentence of the sign-in screens
  components/ KPICard, TankSchematic, TrendChart, DigitalInputsGrid,
              SensorHealthPanel, RecentEventsPanel, and the base
              Button/Card/Badge/StatusIndicator
  hooks/      useLatestData, useAlarms, useTrend — read the selected client
  layouts/    DashboardLayout, Sidebar, TopBar
  pages/      OverviewPage (built out), LiveMonitoringPage, AlarmsPage,
              PlaceholderPage (see "Not built yet" below), and LoginPage with
              its steps in login/
  signals/    the Phase 1 signal catalogue, the rules that turn a
              reading's quality and liveness into what a screen shows,
              and the sensor-health and recent-event figures derived
              from the readings and alarms (derive.ts)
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

`LiveMonitoringPage` and `AlarmsPage`'s detailed views are placeholders by design (out of scope for
this story — see `docs/stories/S-127-dashboard-scaffold.md`). `AlarmsPage` does read the mock alarm
history, so it is a working placeholder rather than an empty one.
