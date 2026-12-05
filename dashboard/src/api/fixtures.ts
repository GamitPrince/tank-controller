// Fixture data for the mock client.
//
// The figures are plausible for the pilot plant but invented: there is no
// customer data here and none may be added. The shapes follow
// interfaces/signals-v1.yaml, so a screen built against these fixtures reads
// the real backend unchanged.

import { SignalId, signals, temperatureIds } from '@/signals/catalog';
import type { AlarmEvent, LatestResponse, SignalReading } from './types';
import type { Plant, RecentEvent, SensorHealth, TimeRange, TrendPoint } from '@/types/index';

/**
 * The plants and tanks the dropdowns offer.
 *
 * Invented names, not a customer's. The real list comes from the backend's
 * ownership tables (S-073), which the dashboard reads once it is wired up.
 */
export const plants: readonly Plant[] = [
  {
    id: 'plant-pilot',
    name: 'Pilot plant',
    tanks: [
      { id: 'tank-1', name: 'Bitumen tank 1', deviceId: 'frdm-pilot-0001' },
      { id: 'tank-2', name: 'Bitumen tank 2', deviceId: 'frdm-pilot-0002' },
    ],
  },
  {
    id: 'plant-north',
    name: 'North yard',
    tanks: [{ id: 'tank-3', name: 'Storage tank A', deviceId: 'frdm-north-0001' }],
  },
] as const;

/** 4 mA reads empty, 20 mA reads full. */
export const LOOP_CURRENT_MIN_MA = 4;
export const LOOP_CURRENT_MAX_MA = 20;

/** The pilot tank's capacity, used to turn a percentage into litres. */
export const TANK_CAPACITY_LITRES = 500_000;

/** Loop current for a level percentage, which is how a transmitter reports. */
export function loopCurrentForPct(pct: number): number {
  const span = LOOP_CURRENT_MAX_MA - LOOP_CURRENT_MIN_MA;
  return LOOP_CURRENT_MIN_MA + (span * pct) / 100;
}

/** The inverse, as the cloud computes it (ADR-0004 decision 10). */
export function pctForLoopCurrent(mA: number): number {
  const span = LOOP_CURRENT_MAX_MA - LOOP_CURRENT_MIN_MA;
  return ((mA - LOOP_CURRENT_MIN_MA) / span) * 100;
}

/**
 * A reading that is good and current. `age_ms` is small but non-zero: a
 * reading always took some time to arrive.
 */
function good(value: number | boolean, unit: string, ageMs = 240): SignalReading {
  return { value, quality: 'good', age_ms: ageMs, liveness: 'live', unit };
}

/** Temperatures in degrees C, warmest in the middle as the burner heats there. */
export const baselineTemperatures: Record<number, number> = {
  [SignalId.TempUpperA]: 85.5,
  [SignalId.TempUpperB]: 84.2,
  [SignalId.TempMiddleA]: 92.1,
  [SignalId.TempMiddleB]: 91.8,
  [SignalId.TempBottomA]: 78.5,
  [SignalId.TempBottomB]: 79.2,
};

export const baselineLevelPct = 65;
export const baselinePressureLevelPct = 63.5;

/**
 * Which digital contacts read true. Channels 1-2 and 10-15 are normally
 * closed, so true is an alarm or a broken wire; channels 3-9 are normally
 * open, so true is "running".
 *
 * One alarm reads true — the low pressure level contact — so a screen built
 * on this fixture is exercised with an alarm standing, not only with a clean
 * plant. It matches the raised event in `baselineAlarms`.
 */
export const baselineDigital: Record<number, boolean> = {
  [SignalId.LevelSwitchHighHigh]: false,
  [SignalId.LevelSwitchLowLow]: false,

  [SignalId.AlarmLevelPressureLow]: true,
  [SignalId.AlarmLevelPressureHigh]: false,
  [SignalId.AlarmLevelRadarLow]: false,
  [SignalId.AlarmLevelRadarHigh]: false,
  [SignalId.AlarmTempMixtureLow]: false,
  [SignalId.AlarmDryRun]: false,

  [SignalId.StatusInletValve]: true,
  [SignalId.StatusInletPump]: true,
  [SignalId.StatusOutletPump]: false,
  [SignalId.StatusOutletValve]: false,
  [SignalId.StatusMixtureMotor]: true,
  [SignalId.StatusBaseHeater]: true,
  [SignalId.StatusMainHeater]: false,
};

/**
 * Every Phase 1 signal, good and current. `atUnixMs` sets the timestamp so a
 * caller can build a fixture at a time of its choosing instead of "now".
 */
export function buildLatest(deviceId: string, atUnixMs: number): LatestResponse {
  const reading: Record<number, SignalReading> = {};

  reading[SignalId.LevelRadarLoopCurrent] = good(
    Number(loopCurrentForPct(baselineLevelPct).toFixed(3)),
    'mA',
  );
  reading[SignalId.LevelPressureLoopCurrent] = good(
    Number(loopCurrentForPct(baselinePressureLevelPct).toFixed(3)),
    'mA',
  );

  for (const id of temperatureIds) {
    reading[id] = good(baselineTemperatures[id], 'degC');
  }

  for (const [id, value] of Object.entries(baselineDigital)) {
    reading[Number(id)] = good(value, 'bool');
  }

  return {
    device_id: deviceId,
    timestamp_unix_ms: atUnixMs,
    signals: reading,
    level: {
      level_pct: baselineLevelPct,
      volume_litres: Math.round((TANK_CAPACITY_LITRES * baselineLevelPct) / 100),
    },
  };
}

/**
 * One alarm standing unacknowledged, one cleared and acknowledged. Enough for
 * a screen to show every row state the history endpoint can return.
 */
export function buildAlarms(atUnixMs: number): AlarmEvent[] {
  return [
    {
      event_id: 42,
      signal_id: SignalId.AlarmLevelPressureLow,
      value: 1,
      state: 'raised',
      timestamp_unix_ms: atUnixMs - 5 * 60_000,
      acknowledged: null,
    },
    {
      event_id: 41,
      signal_id: SignalId.AlarmTempMixtureLow,
      value: 0,
      state: 'cleared',
      timestamp_unix_ms: atUnixMs - 18 * 60_000,
      acknowledged: {
        sub: 'f3c1a2b4-operator',
        role: 'operator',
        timestamp_unix_ms: atUnixMs - 17 * 60_000,
        note: 'Base heater brought back on',
      },
    },
    {
      event_id: 40,
      signal_id: SignalId.AlarmDryRun,
      value: 0,
      state: 'cleared',
      timestamp_unix_ms: atUnixMs - 96 * 60_000,
      acknowledged: null,
    },
  ];
}

export const baselineAlarms = buildAlarms(0);

/** Every sensor healthy: 6 PT100s, 2 transmitters, 2 level switches. */
export function buildSensorHealth(): SensorHealth {
  return {
    temperatureSensors: { healthy: 6, total: 6 },
    levelTransmitters: { healthy: 2, total: 2 },
    levelSwitches: { healthy: 2, total: 2 },
  };
}

const RANGE_SPAN_MS: Record<TimeRange, number> = {
  '1H': 60 * 60_000,
  '6H': 6 * 60 * 60_000,
  '24H': 24 * 60 * 60_000,
  '7D': 7 * 24 * 60 * 60_000,
};

/** Points per series, whatever the range: the span changes, the detail does not. */
export const TREND_POINT_COUNT = 48;

export function rangeSpanMs(range: TimeRange): number {
  return RANGE_SPAN_MS[range];
}

/**
 * A trend for the six PT100s, each as its own series.
 *
 * Each sensor is plotted independently rather than as a side-A/side-B pair:
 * comparing the two sensors of a pair is a Phase 2 check, so a Phase 1 screen
 * must not present them as a comparison.
 *
 * There is no trend endpoint yet, so this is fixture data, not a reading of
 * the backend's per-minute summaries.
 */
export function buildTrend(range: TimeRange, atUnixMs: number): TrendPoint[] {
  const span = RANGE_SPAN_MS[range];
  const step = span / (TREND_POINT_COUNT - 1);

  return Array.from({ length: TREND_POINT_COUNT }, (_, index) => {
    const timestampUnixMs = atUnixMs - span + index * step;
    const values: Record<string, number | null> = {};

    temperatureIds.forEach((id, series) => {
      const definition = signals.find((s) => s.id === id);
      const label = definition?.label ?? String(id);
      const swing = Math.sin((index / TREND_POINT_COUNT) * Math.PI * 2 + series) * 6;
      values[label] = Number((baselineTemperatures[id] + swing).toFixed(1));
    });

    return { timestampUnixMs, values };
  });
}

export function buildRecentEvents(atUnixMs: number): RecentEvent[] {
  const label = (id: number): string =>
    signals.find((s) => s.id === id)?.label ?? String(id);

  return [
    {
      id: 'ev-6',
      timestampUnixMs: atUnixMs - 1_000,
      kind: 'reading',
      signalLabel: label(SignalId.LevelRadarLoopCurrent),
      message: `${loopCurrentForPct(baselineLevelPct).toFixed(2)} mA (${baselineLevelPct}%)`,
    },
    {
      id: 'ev-5',
      timestampUnixMs: atUnixMs - 2_000,
      kind: 'reading',
      signalLabel: label(SignalId.TempMiddleA),
      message: `${baselineTemperatures[SignalId.TempMiddleA].toFixed(1)} °C`,
    },
    {
      id: 'ev-4',
      timestampUnixMs: atUnixMs - 64_000,
      kind: 'reading',
      signalLabel: label(SignalId.StatusMainHeater),
      message: 'Heater off',
    },
    {
      id: 'ev-3',
      timestampUnixMs: atUnixMs - 5 * 60_000,
      kind: 'alarm_raised',
      signalLabel: label(SignalId.AlarmLevelPressureLow),
      message: 'Alarm raised',
    },
    {
      id: 'ev-2',
      timestampUnixMs: atUnixMs - 17 * 60_000,
      kind: 'alarm_cleared',
      signalLabel: label(SignalId.AlarmTempMixtureLow),
      message: 'Alarm cleared, acknowledged by operator',
    },
    {
      id: 'ev-1',
      timestampUnixMs: atUnixMs - 96 * 60_000,
      kind: 'alarm_cleared',
      signalLabel: label(SignalId.AlarmDryRun),
      message: 'Alarm cleared',
    },
  ];
}
