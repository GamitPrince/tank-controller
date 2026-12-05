# The mock API client

`createMockClient()` implements `TankApiClient` (`src/api/types.ts`), the same shape the real HTTP
client will implement once the backend is wired up. Every screen reaches the client only through
`useLatestData` / `useAlarms` (`src/hooks/`), so swapping the mock for the real client later should
not touch a screen.

```ts
import { createMockClient } from '@/api/mock';

const client = createMockClient();
await client.getLatest('frdm-pilot-0001');   // GET /v1/devices/{device_id}/latest
await client.getAlarms('tank-1');            // GET /v1/tanks/{tank_id}/alarms
client.getSensorHealth();                    // not a backend endpoint yet — see below
client.getRecentEvents();
client.getTrend('24H');                      // not a backend endpoint yet — see below
```

The app uses one shared instance, `mockClient`, exported from the same module, so an injected
fault is visible everywhere.

## Where the data comes from

`src/api/fixtures.ts` builds the responses from the Phase 1 signal catalogue in
`src/signals/catalog.ts`, which is a transcription of `interfaces/signals-v1.yaml`. Readings drift
slightly over time (`src/api/mock.ts`'s `withDrift`) so a screen can be seen updating rather than
showing a frozen number.

`getSensorHealth` and `getTrend` are not real backend endpoints — there is no sensor-health summary
or trend endpoint yet. They exist here only so the Overview page's sensor-health panel and trend
chart have something to render; when those endpoints are specced, this file's shape should follow
them rather than invent its own.

## Responses resolve instantly

There is no artificial network delay (spec `[Confirm]` 2: deferred to Phase 2 if it is ever
needed). The movement you see on screen comes from the poll interval
(`POLL_INTERVAL_MS` in `useLatestData.ts`, 200 ms), not from simulated latency.

## Injecting a fault

```ts
import { mockClient } from '@/api/mock';
import { SignalId } from '@/signals/catalog';

// A sensor stops reporting: its value is withheld, not replaced with a guess.
mockClient.injectFault({ signalId: SignalId.TempUpperA, quality: 'failed-sensor' });

// A reading goes stale: present it as not current regardless of its quality.
mockClient.injectFault({ signalId: SignalId.LevelRadarLoopCurrent, quality: 'good', stale: true });

mockClient.clearFault(SignalId.TempUpperA); // clears one
mockClient.clearFault();                    // clears all of them
```

A fault on the radar level transmitter also withdraws `level.level_pct` and `level.volume_litres`
from the response, because the cloud computes both from that one reading (ADR-0004 decision 10)
and must not fall back to the pressure transmitter — comparing the two is a Phase 2 check.

## How a reading becomes what a screen shows

`src/signals/present.ts` is the one place a signal's `quality` and `liveness` become a state, a
word and a formatted figure. The rule that matters most: **a reading that is not current wins over
its own quality.** A fault the device stopped reporting is shown as stale, not as a fault happening
now (AGENTS.md section 7: never show stale data as live). See `src/signals/present.test.ts` for
every quality/liveness combination this covers.
