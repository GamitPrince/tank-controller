// The backend's responses, turned into the shapes the screens read.
//
// The backend (backend/tankapi/latest.py, alarm_history.py,
// reading_minutes.py) names and scales things its own way: values come as the
// device sent them, qualities and states in its own words. Each function here
// maps one response and checks every word it maps, so an unexpected word is an
// error rather than a guess: a reading the dashboard cannot place is never
// shown as good or live.

import { ApiError } from './errors';
import { signalById, temperatureIds } from '@/signals/catalog';
import type {
  AlarmEvent,
  AlarmState,
  AlarmsResponse,
  LatestResponse,
  LevelStatus,
  Liveness,
  Quality,
  SignalReading,
} from './types';
import type { TrendPoint } from '@/types/index';

// ---- What the backend sends (only the fields read here). ----

export interface LatestValueWire {
  signal_id: number;
  t: number;
  quality: string;
  age_ms: number;
  value: number | boolean | null;
  liveness: string;
}

export interface LatestWire {
  device_id: string;
  server_time: number;
  last_t: number | null;
  values: LatestValueWire[];
  level: { status: string; level_percent: number | null; volume_l: number | null };
}

export interface AlarmEventWire {
  id: number;
  t: number;
  threshold_id: number;
  measure: string;
  signal_id: number;
  state: string;
  reason: string | null;
  value: number | null;
  acknowledged: { subject: string; role: string; at: number; note: string | null } | null;
}

export interface AlarmHistoryWire {
  events: AlarmEventWire[];
  more: boolean;
}

export interface ReadingMinuteWire {
  minute: string;
  signal_id: number;
  good_samples: number;
  avg_value: number | null;
}

export interface ReadingMinutesWire {
  minutes: ReadingMinuteWire[];
  more: boolean;
}

// ---- Word maps. A word not listed here is a bad response. ----

const QUALITIES: Record<string, Quality> = {
  good: 'good',
  stale: 'stale',
  out_of_range: 'out-of-range',
  fault: 'fault',
  unconfigured: 'unconfigured',
};

const LIVENESS: Record<string, Liveness> = {
  live: 'live',
  stale: 'stale',
  'time-unknown': 'time-unknown',
};

const LEVEL_STATUSES: readonly LevelStatus[] = [
  'ok',
  'fault',
  'out_of_range',
  'stale',
  'time_unknown',
  'unconfigured',
  'no_reading',
];

const ALARM_STATES: Record<string, AlarmState> = {
  high: 'raised',
  low: 'raised',
  normal: 'cleared',
  cannot_evaluate: 'cannot-evaluate',
};

const MS_PER_S = 1_000;
const MS_PER_MINUTE = 60_000;
const SIGNAL_MEASURE = 'signal';

function lookup<T>(map: Record<string, T>, word: string): T {
  if (!Object.prototype.hasOwnProperty.call(map, word)) throw new ApiError('bad-response');
  return map[word];
}

/** A transmitted integer in engineering units, without float noise. */
export function scaled(raw: number, scale: number): number {
  const decimals = Math.max(0, Math.ceil(-Math.log10(scale)));
  return Number((raw * scale).toFixed(decimals));
}

// ---- Latest values. ----

function reading(wire: LatestValueWire, serverTimeS: number): SignalReading | null {
  const definition = signalById(wire.signal_id);
  // A signal the dashboard does not know cannot be scaled or named: leave it out.
  if (!definition) return null;

  const liveness = lookup(LIVENESS, wire.liveness);
  const value = typeof wire.value === 'number' ? scaled(wire.value, definition.scale) : wire.value;
  // The backend's age_ms is the reading's age inside its scan; the screen
  // shows age against the server clock, so the scan's own age is added.
  const scanAgeMs = Math.max(0, Math.round((serverTimeS - wire.t) * MS_PER_S));
  return {
    value,
    quality: lookup(QUALITIES, wire.quality),
    age_ms: liveness === 'time-unknown' ? null : scanAgeMs + wire.age_ms,
    liveness,
    unit: definition.unit,
  };
}

export function adaptLatest(wire: LatestWire): LatestResponse {
  if (!Array.isArray(wire?.values) || !wire.level) throw new ApiError('bad-response');

  const signals: Record<number, SignalReading> = {};
  for (const value of wire.values) {
    const adapted = reading(value, wire.server_time);
    if (adapted) signals[value.signal_id] = adapted;
  }

  const status = wire.level.status as LevelStatus;
  if (!LEVEL_STATUSES.includes(status)) throw new ApiError('bad-response');
  const ok = status === 'ok';

  return {
    device_id: wire.device_id,
    timestamp_unix_ms: wire.last_t === null ? null : wire.last_t * MS_PER_S,
    signals,
    level: {
      level_pct: ok ? wire.level.level_percent : null,
      volume_litres: ok ? wire.level.volume_l : null,
      status,
    },
  };
}

// ---- Alarm history. ----

function alarmValue(wire: AlarmEventWire): number | null {
  if (wire.value === null || wire.measure !== SIGNAL_MEASURE) return wire.value;
  const definition = signalById(wire.signal_id);
  return definition ? scaled(wire.value, definition.scale) : wire.value;
}

function alarmEvent(wire: AlarmEventWire): AlarmEvent {
  const ack = wire.acknowledged;
  return {
    event_id: wire.id,
    threshold_id: wire.threshold_id,
    signal_id: wire.signal_id,
    value: alarmValue(wire),
    state: lookup(ALARM_STATES, wire.state),
    reason: wire.reason,
    timestamp_unix_ms: wire.t * MS_PER_S,
    acknowledged: ack
      ? { sub: ack.subject, role: ack.role, timestamp_unix_ms: ack.at, note: ack.note }
      : null,
  };
}

export function adaptAlarms(wire: AlarmHistoryWire): AlarmsResponse {
  if (!Array.isArray(wire?.events)) throw new ApiError('bad-response');
  return { alarms: wire.events.map(alarmEvent), more: Boolean(wire.more) };
}

// ---- Per-minute readings, as a temperature trend. ----

const TEMPERATURE_IDS: readonly number[] = temperatureIds;

function seriesName(signalId: number): string {
  return signalById(signalId)?.label ?? String(signalId);
}

/** Every minute in [startMs, endMs), each series null until a row fills it. */
function emptyMinutes(startMs: number, endMs: number): Map<number, TrendPoint> {
  const points = new Map<number, TrendPoint>();
  const first = Math.ceil(startMs / MS_PER_MINUTE) * MS_PER_MINUTE;
  for (let t = first; t < endMs; t += MS_PER_MINUTE) {
    const values: Record<string, number | null> = {};
    for (const id of TEMPERATURE_IDS) values[seriesName(id)] = null;
    points.set(t, { timestampUnixMs: t, values });
  }
  return points;
}

/**
 * The six PT100 averages per minute, oldest first. A minute with no row, or
 * with no good sample, is null: a gap, never zero and never carried over.
 */
export function adaptTrend(
  rows: readonly ReadingMinuteWire[],
  startMs: number,
  endMs: number,
): TrendPoint[] {
  const points = emptyMinutes(startMs, endMs);
  for (const row of rows) {
    if (!TEMPERATURE_IDS.includes(row.signal_id)) continue;
    const at = Date.parse(row.minute);
    if (Number.isNaN(at)) throw new ApiError('bad-response');
    const point = points.get(at);
    if (!point || row.good_samples === 0 || row.avg_value === null) continue;
    const definition = signalById(row.signal_id);
    point.values[seriesName(row.signal_id)] = scaled(row.avg_value, definition?.scale ?? 1);
  }
  return [...points.values()];
}
