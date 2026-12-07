// The mock API client.
//
// It implements TankApiClient, the same interface the real HTTP client will
// implement, so swapping it in later changes no screen. It makes no network
// call: everything comes from src/api/fixtures.ts.
//
// Responses resolve immediately rather than after an artificial delay (spec
// [Confirm] 2), which keeps the tests deterministic. The screens poll, so the
// movement a developer sees comes from the poll interval, not from latency
// invented here.

import {
  buildAlarms,
  buildLatest,
  buildRecentEvents,
  buildSensorHealth,
  buildTrend,
  pctForLoopCurrent,
  TANK_CAPACITY_LITRES,
} from './fixtures';
import { SignalId, temperatureIds } from '@/signals/catalog';
import type { AlarmsResponse, LatestResponse, Quality, TankApiClient } from './types';
import type { RecentEvent, SensorHealth, TimeRange, TrendPoint } from '@/types/index';

/** A fault the caller can inject, to see how a screen reports it. */
export interface InjectedFault {
  signalId: number;
  quality: Quality;
  /** Marks the reading not current, so the screen must not show it as live. */
  stale?: boolean;
}

export interface MockClientOptions {
  deviceId?: string;
  /** Returns the current time; injected so a test can fix the clock. */
  now?: () => number;
}

export interface MockClient extends TankApiClient {
  getSensorHealth(): SensorHealth;
  getRecentEvents(): RecentEvent[];
  /** Fixture trend data. There is no trend endpoint on the backend yet. */
  getTrend(range: TimeRange): TrendPoint[];
  /** Flags one signal, replacing any fault already injected on it. */
  injectFault(fault: InjectedFault): void;
  /** Drops an injected fault, or all of them when no id is given. */
  clearFault(signalId?: number): void;
}

/** How far a reading drifts from its baseline, so a screen is seen moving. */
const DRIFT_PERIOD_MS = 60_000;
const TEMPERATURE_DRIFT_DEGC = 1.5;
const LEVEL_DRIFT_PCT = 2;

function drift(atUnixMs: number, amplitude: number, phase: number): number {
  const angle = (2 * Math.PI * atUnixMs) / DRIFT_PERIOD_MS + phase;
  return Math.sin(angle) * amplitude;
}

export function createMockClient(options: MockClientOptions = {}): MockClient {
  const deviceId = options.deviceId ?? 'frdm-pilot-0001';
  const now = options.now ?? ((): number => Date.now());
  const faults = new Map<number, InjectedFault>();

  function applyFaults(latest: LatestResponse): LatestResponse {
    if (faults.size === 0) return latest;

    const signals = { ...latest.signals };
    for (const fault of faults.values()) {
      const reading = signals[fault.signalId];
      if (!reading) continue;

      signals[fault.signalId] = {
        ...reading,
        quality: fault.quality,
        // A failed sensor is flagged and excluded, never silently replaced.
        value: fault.quality === 'good' ? reading.value : null,
        liveness: fault.stale ? 'stale' : reading.liveness,
        age_ms: fault.stale ? 30_000 : reading.age_ms,
      };
    }

    // Level percent comes from the radar reading, so a faulted radar leaves
    // the cloud with nothing to compute from.
    const radar = signals[SignalId.LevelRadarLoopCurrent];
    const radarUsable = radar && radar.quality === 'good' && radar.liveness !== 'stale';

    return {
      ...latest,
      signals,
      level: radarUsable ? latest.level : { level_pct: null, volume_litres: null },
    };
  }

  function withDrift(latest: LatestResponse, atUnixMs: number): LatestResponse {
    const signals = { ...latest.signals };

    temperatureIds.forEach((id, index) => {
      const reading = signals[id];
      if (typeof reading.value !== 'number') return;
      const value = reading.value + drift(atUnixMs, TEMPERATURE_DRIFT_DEGC, index);
      signals[id] = { ...reading, value: Number(value.toFixed(2)) };
    });

    const radar = signals[SignalId.LevelRadarLoopCurrent];
    let level = latest.level;
    if (typeof radar.value === 'number') {
      const pct = pctForLoopCurrent(radar.value) + drift(atUnixMs, LEVEL_DRIFT_PCT, 0);
      const mA = 4 + (pct / 100) * 16;
      signals[SignalId.LevelRadarLoopCurrent] = { ...radar, value: Number(mA.toFixed(3)) };
      level = {
        level_pct: Number(pct.toFixed(1)),
        volume_litres: Math.round((TANK_CAPACITY_LITRES * pct) / 100),
      };
    }

    return { ...latest, signals, level };
  }

  return {
    async getLatest(requestedDeviceId: string): Promise<LatestResponse> {
      const at = now();
      const base = buildLatest(requestedDeviceId || deviceId, at);
      return applyFaults(withDrift(base, at));
    },

    async getAlarms(_tankId: string): Promise<AlarmsResponse> {
      return { alarms: buildAlarms(now()), more: false };
    },

    getSensorHealth(): SensorHealth {
      const health = buildSensorHealth();
      if (faults.size === 0) return health;

      // A faulted PT100 is one fewer healthy temperature sensor.
      const faultedTemperatures = [...faults.values()].filter(
        (f) => f.quality !== 'good' && (temperatureIds as readonly number[]).includes(f.signalId),
      ).length;

      return {
        ...health,
        temperatureSensors: {
          healthy: health.temperatureSensors.total - faultedTemperatures,
          total: health.temperatureSensors.total,
        },
      };
    },

    getRecentEvents(): RecentEvent[] {
      return buildRecentEvents(now());
    },

    getTrend(range: TimeRange): TrendPoint[] {
      return buildTrend(range, now());
    },

    injectFault(fault: InjectedFault): void {
      faults.set(fault.signalId, fault);
    },

    clearFault(signalId?: number): void {
      if (signalId === undefined) faults.clear();
      else faults.delete(signalId);
    },
  };
}

/** The client the screens use. One instance, so injected faults are shared. */
export const mockClient = createMockClient();
