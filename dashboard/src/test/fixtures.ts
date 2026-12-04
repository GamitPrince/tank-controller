/**
 * Bodies shaped exactly as the backend sends them, for the tests to feed in.
 *
 * The figures are the scaled integers the device transmits, because that is
 * what the API carries: 1480 microamps of loop current, 8550 centi-degrees. A
 * fixture that held 14.8 or 85.5 would hide the scaling the tiles have to do.
 */

import { SIGNALS } from '../signals/catalog';
import type { AlarmEvent, AlarmHistory, Latest, LatestValue, Quality } from '../api/types';

export const BOOT_ID = '0123456789abcdef';
export const DEVICE_ID = 'frdm-0001';
export const TANK_ID = 7;

/** A plausible transmitted value for each signal, in signal-list units. */
const SENT: Record<number, number | boolean> = {
  1001: 14_800, // 14.80 mA
  1002: 12_250, // 12.25 mA
  2001: 8550, // 85.50 degC
  2002: 8490,
  2003: 8120,
  2004: 8075,
  2005: 7840,
  2006: 7795,
  3001: false, // normally closed: false is not tripped
  3002: false,
  3011: false,
  3012: false,
  3013: false,
  3014: false,
  3015: false,
  3016: false,
  3021: true, // normally open: true is open or running
  3022: true,
  3023: false,
  3024: false,
  3025: true,
  3026: true,
  3027: false,
  9001: 86_400,
  9002: 170, // 17.0 %
  9003: true,
  9004: false,
};

export function makeValue(signalId: number, overrides: Partial<LatestValue> = {}): LatestValue {
  return {
    signal_id: signalId,
    t: 1_800_000_000,
    boot_id: BOOT_ID,
    sequence: 42,
    signal_list_version: 1,
    quality: 'good',
    age_ms: 120,
    value: SENT[signalId] ?? 0,
    liveness: 'live',
    ...overrides,
  };
}

/**
 * A body with every signal of the list present, good and live.
 *
 * `server_time` sits one second after the scan, so a reading is a little over a
 * second old the moment the body arrives, as a real one is.
 */
export function makeLatest(overrides: Partial<Latest> = {}): Latest {
  const t = 1_800_000_000;
  return {
    device_id: DEVICE_ID,
    server_time: t + 1,
    device: 'live',
    last_t: t,
    values: SIGNALS.map((signal) => makeValue(signal.id, { t })),
    level: {
      status: 'ok',
      t,
      quality: 'good',
      age_ms: 120,
      liveness: 'live',
      level_mm: 3400,
      level_percent: 68.0,
      volume_l: 27_200,
      table_version: 3,
      calculation_version: 1,
    },
    ...overrides,
  };
}

/** The same body with one signal given a different quality and value. */
export function withQuality(
  latest: Latest,
  signalId: number,
  quality: Quality,
  value: number | boolean | null,
): Latest {
  return {
    ...latest,
    values: latest.values.map((entry) =>
      entry.signal_id === signalId ? { ...entry, quality, value } : entry,
    ),
  };
}

export function makeAlarmEvent(overrides: Partial<AlarmEvent> = {}): AlarmEvent {
  return {
    id: 1,
    t: 1_800_000_000,
    threshold_id: 11,
    measure: 'signal',
    signal_id: 2001,
    direction: 'high',
    alarm_class: 'critical',
    limit: 9000,
    deadband: 50,
    state: 'high',
    reason: null,
    value: 9120,
    quality: 'good',
    acknowledged: null,
    ...overrides,
  };
}

export function makeAlarmHistory(events: AlarmEvent[] = []): AlarmHistory {
  return {
    tank_id: TANK_ID,
    from: 1_799_956_800,
    to: 1_800_000_001,
    events,
    more: false,
    untimed: 0,
  };
}

/** A `Response` the way `fetch` would answer, for `vi.stubGlobal('fetch', ...)`. */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
