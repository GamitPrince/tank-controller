# S-137: Dashboard real API client

- Story ID: S-137 (issue #288).
- Epic: E5, Phase 1 dashboard. Points: 3. Priority: Should. Component: dashboard (`dashboard/`). Review flag: one collaborator other than the author (prinz-assists, QA owner). Not a safety path; `.github/`, `interfaces/` and `backend/` are not touched; no migration; **no new dependency** (the client uses the browser's `fetch`, the tests Vitest's `vi.fn`).
- Follows S-127 (scaffold and mock client), S-128 (layout) and S-125 (main tank screen). Reads the endpoints of S-084/S-086, S-091/S-094 and S-118/S-135.

## Split (decided by the tech lead, 8 Dec 2026)
The approved scope came to about 1,650 changed lines, so it is delivered as two stories, each with its own issue and PR:
- **S-137 (this story, #288): the client.** `errors.ts`, `adapt.ts`, `http.ts`, `client.ts` and their tests; the type additions (`stale` quality, `LevelStatus`, `cannot-evaluate`, nullable `timestamp_unix_ms`); `scale` in the catalogue; the `stale` case in `present.ts`; the Vite proxy and `env.example`. `getTrend` is on the HTTP client's own type only. No hook, page or layout changes, so the screens still read the mock.
- **S-138: wiring the screens** (`docs/stories/S-138-dashboard-screen-wiring.md`): `getTrend` on `TankApiClient`, the hooks and layout reading the selected client, `useTrend`, derived sensor health and recent events, the alarm states and standing count, and the http-mode docs.
Acceptance criteria 6, 7 (the hooks part) and 9 move to S-138.

## Goal
Let the dashboard show real plant data from the local FastAPI backend instead of fixtures, behind the same `TankApiClient` shape the screens already use, with a build-time switch between the mock and the real client. Errors, stale and time-unknown values must read as such, never as live.

## Phase check
Phase 1, read-only monitoring. The client only issues `GET` requests to the backend's `/v1` read routes. It has no method that writes, and nothing it does reaches a device: the backend never commands a device in Phase 1 and the browser never talks to the MQTT broker (ADR-0008 decision 5). The backend's write routes (acknowledge, thresholds, level configuration, limits, claim) are **not** called in this story. Nothing touches trips, interlocks, safe states or the hardwired safety chain (AGENTS.md section 1). Local only: no Cognito sign-in UI, no AWS account, no deployment.

## Component(s)
Dashboard (`dashboard/`): `src/api/`, `src/hooks/`, `src/signals/catalog.ts`, `vite.config.ts`, and the data wiring of `src/pages/OverviewPage.tsx`.

## Review flags
One collaborator other than the author. No EE review, no `safety` label, no interfaces review (`interfaces/` is read, not changed).

## Decisions already made
- **ADR-0008 decision 1:** FastAPI backend, TypeScript/React SPA. Decision 2: login is Cognito; the browser sends the **access token** as `Authorization: Bearer <token>` (S-075). Decision 5: live updates by SSE with polling fallback; the browser never talks to the broker. Decision 8: Vitest, 80% line gate counting all dashboard code.
- **ADR-0004 decision 9:** `interfaces/signals-v1.yaml` is the one signal definition; each value is a transmitted integer times `scale` (temperatures in centi-°C, loop currents in µA). Decision 10: level % and volume come from the backend, never computed in the browser.
- **S-075/S-076:** no or bad token → 401 with `WWW-Authenticate: Bearer`; a valid token with no usable role or customer → 403; auth not configured on the server → 503.
- **S-078/S-091:** an unknown tank or device and another customer's answer the same 404.
- **S-083/S-084:** every latest value carries `liveness` `live | stale | time-unknown`; `device` gives the same for the device as a whole. Show a value as live only when `liveness` is `live` and `quality` is `good`.
- **S-086:** `level` has a `status`; figures exist only when it is `ok`.
- **S-118/S-135:** per-minute aggregates over `[start_time, end_time)`, at most 1440 rows per call across all signals, 31-day maximum; empty on SQLite.
- **S-127:** `src/api/types.ts` is the contract the screens see; the real client implements the same `TankApiClient` so no screen changes.
- **AGENTS.md section 7:** never show stale data as live; failed sensors flagged and excluded, never silently replaced; no hardcoded values (config or constants).

## What the backend actually returns (read from `backend/tankapi/` on `origin/develop`, 8 Dec 2026)
The S-127 types were transcribed before the endpoints were read, and differ. The real client **adapts** the backend's shape to the existing `types.ts` shape (plus the additions below), so screens stay unchanged.

| Endpoint | Backend shape | Dashboard shape today | Adapter rule |
|---|---|---|---|
| `GET /v1/devices/{device_id}/latest` | `{device_id, server_time (s), device: Liveness, last_t, values: [{signal_id, t, boot_id, sequence, signal_list_version, quality, age_ms, value: int\|bool\|null, liveness}], level: {status, t, quality, age_ms, liveness, level_mm, level_percent, volume_l, ...}}` | `{device_id, timestamp_unix_ms, signals: {id: {value, quality, age_ms, liveness, unit}}, level: {level_pct, volume_litres}}` | `values[]` → `signals` keyed by id; `value × scale` from the catalog, unit from the catalog; `server_time × 1000` → `timestamp_unix_ms`; `level_percent`/`volume_l` only when `status` is `ok`, otherwise `null` with the status kept (new `LevelResult.status`). A signal in the catalog but absent from `values` is not invented. |
| Quality names | `good`, `stale`, `out_of_range`, `fault`, `unconfigured` | `good`, `failed-sensor`, `out-of-range`, `fault`, `unconfigured` | `out_of_range` → `out-of-range`; `stale` → see `[Confirm]` 3. An unknown name is an error, never `good`. |
| `GET /v1/tanks/{tank_id}/alarms?from=&to=&limit=` (`from`, `to` **required**, Unix s) | `{tank_id, from, to, events: [{id, t, threshold_id, measure, signal_id, direction, alarm_class, limit, deadband, state: normal\|high\|low\|cannot_evaluate, reason, value: float\|null, quality, acknowledged: {subject, role, at, note}\|null}], more, untimed}` | `{alarms: [{event_id, signal_id, value, state: raised\|cleared, timestamp_unix_ms, acknowledged: {sub, role, timestamp_unix_ms, note}}], more}` | `id`→`event_id`, `t×1000`→`timestamp_unix_ms`, `subject`→`sub`, `at`→`timestamp_unix_ms`; `high`/`low` → `raised`, `normal` → `cleared`, `cannot_evaluate` → see `[Confirm]` 4. The window is the last 24 h (`ALARM_WINDOW_S`). |
| `GET /v1/tanks/{tank_id}/readings/minutes?start_time=&end_time=&limit=` | `{tank_id, start_time, end_time, minutes: [{minute (ISO), signal_id, samples, good_samples, worst_quality, min_value, max_value, avg_value, true_samples}], more}` | `TrendPoint[]` (`{timestampUnixMs, values: {seriesName: number\|null}}`), from `mockClient.getTrend` (sync, mock only) | Temperature signals only; `avg_value × scale` per minute; a minute with `good_samples` 0 or no row is a `null` gap, never zero. Ordered oldest first for the chart. |

## Files to create or change
- `dashboard/src/api/http.ts` (new): `createHttpClient({ baseUrl, token, fetch })` implementing `TankApiClient`; one private `getJson(path, query)` that sets `Authorization: Bearer`, `Accept: application/json`, `cache: 'no-store'`, method `GET` only.
- `dashboard/src/api/adapt.ts` (new): pure functions backend shape → `types.ts` shape (latest, alarms, minutes → trend), each tested alone.
- `dashboard/src/api/errors.ts` (new): `ApiError` with `kind`: `unauthenticated` (401), `forbidden` (403), `not-found` (404), `unavailable` (503), `server` (other 5xx), `bad-request` (422/other 4xx), `network` (fetch rejected), `bad-response` (unparseable or unknown enum value); each with a fixed human message.
- `dashboard/src/api/client.ts` (new): reads the Vite env once and exports `apiClient` (mock or HTTP) and `apiConfig` (selected tank and device, poll intervals). Throws at start-up when `VITE_API_MODE=http` and a required variable is missing, rather than falling back to the mock.
- `dashboard/src/api/types.ts`: add `getTrend(tankId, range): Promise<TrendPoint[]>` to `TankApiClient`; `LevelResult.status`; the alarm state and quality additions decided in `[Confirm]` 3 and 4.
- `dashboard/src/api/mock.ts`: `getTrend` made async with the new signature, fixtures unchanged.
- `dashboard/src/signals/catalog.ts`: add `scale` to each signal, transcribed from `interfaces/signals-v1.yaml`; `catalog.test.ts` pins it.
- `dashboard/src/hooks/useLatestData.ts`, `useAlarms.ts`: default client and interval from `client.ts` instead of `mockClient`; keep the last value on error but report it (already so).
- `dashboard/src/hooks/useTrend.ts` (new): fetches the trend on range change, with loading and error state.
- `dashboard/src/pages/OverviewPage.tsx`: **data wiring only** — trend from `useTrend` instead of `mockClient.getTrend`; see `[Confirm]` 5 for sensor health and recent events. No layout or visual change.
- `dashboard/vite.config.ts`: dev-server proxy `/v1` → `VITE_API_PROXY_TARGET` (default `http://127.0.0.1:8000`), because the backend has no CORS middleware and this story does not add one.
- `dashboard/env.example` (new, committed, no secrets): every variable with a placeholder. Named without the leading dot, like `backend/env.example`, because `pr-policy` refuses any path starting `.env`.
- `dashboard/src/api/*.test.ts` (new) for `http`, `adapt`, `errors`, `client`; `hooks.test.ts` and `pages.test.tsx` extended.
- `dashboard/README.md`, `dashboard/src/api/MOCK_API.md` (how to switch, how to run against the local backend), `CHANGELOG.md`, `docs/stories/README.md`.

### Configuration (Vite env, read in `client.ts` only)
| Variable | Meaning | Default |
|---|---|---|
| `VITE_API_MODE` | `mock` or `http` | `mock` |
| `VITE_API_BASE_URL` | Prefix for requests; empty uses the dev proxy | empty |
| `VITE_API_PROXY_TARGET` | Dev proxy target (vite.config only) | `http://127.0.0.1:8000` |
| `VITE_API_TOKEN` | Access token for local use only | none; required in `http` mode |
| `VITE_TANK_ID`, `VITE_DEVICE_ID` | The one tank and its device shown in `http` mode | none; required in `http` mode |
| `VITE_POLL_INTERVAL_MS` | Latest-values poll in `http` mode | `5000` |

The token goes only in `dashboard/.env.local` (already in `dashboard/.gitignore`). A `VITE_` variable is compiled into the bundle, so `http` mode with a token is for a developer's machine only and is never built for deployment; `client.ts` says so and `[Confirm]` 1 covers the real sign-in.

## Interfaces touched
None changed. Reads the HTTP surface of `backend/tankapi/latest.py`, `alarm_history.py`, `reading_minutes.py` and the scales in `interfaces/signals-v1.yaml`.

## Acceptance criteria
1. With `VITE_API_MODE` unset or `mock`, the app and every test behave exactly as before (mock client, no network).
2. With `http`, the client issues only `GET` to `/v1/devices/{device_id}/latest`, `/v1/tanks/{tank_id}/alarms` and `/v1/tanks/{tank_id}/readings/minutes`, each with `Authorization: Bearer <token>`; path segments are URI-encoded. No other method exists on the client.
3. Latest values are adapted as in the table: values scaled by the catalog, units from the catalog, a value whose quality has none stays `null`, `liveness` passed through unchanged; a `stale` or `time-unknown` value is never shown as live. A signal the backend did not return is absent, not filled.
4. Level % and volume appear only when the backend's `level.status` is `ok`; otherwise both are `null` and the status is kept for the screen.
5. Alarms are requested for the last 24 h and adapted as in the table; `cannot_evaluate` is not shown as cleared.
6. The trend for 1H/6H/24H/7D shows the six temperature averages per minute (per `[Confirm]` 6 for ranges that need more than one page), oldest first, gaps as `null`.
7. 401, 403, 404, 503, other 5xx, 422, a network failure and an unparseable or unexpected response each produce an `ApiError` of the right kind; the hooks keep the last value but expose the error, and the existing error display shows it. A failed poll never refreshes the "last updated" time.
8. `http` mode with a missing `VITE_API_TOKEN`, `VITE_TANK_ID` or `VITE_DEVICE_ID` fails at start-up with a clear message; it never falls back to fixtures.
9. No real data screen shows fixture data while in `http` mode (`[Confirm]` 5).
10. `dashboard/ci.sh` passes: type-check, lint, Vitest with ≥ 80% line coverage, build.

## Test plan
Vitest (jsdom), in CI through `dashboard/ci.sh`, 80% gate. All screen tests keep the mock client. The HTTP client is tested with an injected `fetch` (`vi.fn`), no real network:
- request URL, query (`from`/`to`, `start_time`/`end_time` ISO with `Z`, `limit`), method `GET`, `Authorization` header, encoded path;
- each status (200, 401, 403, 404, 422, 503, 500) and a rejected `fetch` → the right `ApiError.kind`;
- invalid JSON and an unknown quality, liveness or state → `bad-response`, never a default;
- adapters with backend-shaped fixtures copied from the backend's own pydantic models: scaling (centi-°C, µA), boolean contacts, `null` values for fault/unconfigured, every liveness, every level status, alarm state mapping, acknowledgement mapping, minute rows with gaps and `good_samples` 0, ordering;
- `client.ts`: mock by default; `http` with all variables; `http` with each one missing throws;
- hooks: interval from config; error after success keeps the value and sets the error; `useTrend` refetches on range change.
Manual, not counted: run the backend locally with a local JWKS file and a locally signed token (as `backend/tests` do), start the simulator's batches through ingest, run `npm run dev` in `http` mode and check the overview shows values, then stop the simulator and see them turn stale; record the result in the PR.

## Out of scope
Any backend change (new endpoints, CORS, SSE); the Cognito sign-in UI and token refresh; acknowledging alarms from the dashboard (a write, S-093, its own story); a tank or plant picker fed by the backend; the SSE stream (polling only here); OpenAPI type generation (S-127 `[Confirm]` 4); deployment, AWS, Docker; any layout or visual change beyond wiring data in; Playwright e2e.

## Open questions
1. `[Confirm]` **Sign-in later.** Here the token comes from `VITE_API_TOKEN` in `.env.local`, for local use only. Proposed later story: Cognito Hosted UI with authorization code + PKCE, access token held in memory (not `localStorage`), refreshed before expiry, 401 → back to sign-in. Agree?
2. `[Confirm]` **Backend gaps found, not built here** (each a later backend story): (a) no endpoint lists the caller's plants and tanks, so `http` mode shows one tank from `VITE_TANK_ID`; (b) no tank → current device lookup, so `VITE_DEVICE_ID` is set by hand; (c) no SSE stream, so polling at 5 s; (d) no CORS, so the Vite dev proxy is used, and a deployed SPA needs the CDN to serve `/v1` on the same origin or a CORS rule; (e) no sensor-health or recent-events endpoint; (f) the minutes endpoint has no `signal_id` filter, so its 1440-row limit covers every signal (≈ 23 signals per minute ≈ 1 h per call).
3. `[Confirm]` **Backend quality `stale`** (the device marked the reading stale) has no dashboard quality. Proposal: add `'stale'` to the dashboard `Quality` union; the backend already reports such a value's `liveness` as `stale`, so it is shown as not live. Needs a one-line case in `signals/present.ts`, a presentation file — OK?
4. `[Confirm]` **Alarm `cannot_evaluate`** has no dashboard state. Proposal: add `'cannot-evaluate'` to `AlarmEvent.state`, counted as standing (not cleared) and labelled "Cannot evaluate" with its reason. Also touches presentation — OK?
5. `[Confirm]` **Sensor health and recent events** come only from fixtures. In `http` mode, showing them would present invented data as plant data. Proposal: derive sensor health from the latest values (a pure function over quality and liveness) and recent events from the alarm history; anything that cannot be derived shows "Not available". This changes what two panels show — your call before I touch them.
6. `[Confirm]` **Trend ranges.** Because of gap 2(f), 1H fits one call, 6H needs ~6, 24H ~24 and 7D ~170. Proposal: 1H and 6H page through `more` (oldest-first assembly, capped at 8 calls); 24H and 7D show "Not available yet" in `http` mode until the backend gains a signal filter or coarser buckets. Alternative: a backend story first.
7. `[Confirm]` The `TankApiClient` gains `getTrend(tankId, range)` (async). This changes the mock's `getTrend` signature and one line in `OverviewPage`. OK as "wiring data in"?

## PR checklist notes
Branch `feature/S-137-dashboard-api-client` from `origin/develop`. Title `feat(dashboard): real API client for the dashboard (S-137)`. `Closes #288`. No safety path, no `interfaces/`, `.github/` or `backend/` change, no new dependency, no secret: `.env.local` stays ignored and `env.example` holds placeholders only. Expected size near the 300-line guide; if the adapters and tests push past it, split the trend (`[Confirm]` 6) into its own story. Co-author prinz-assists.
