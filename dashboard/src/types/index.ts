// Types the screens use that are not part of the backend contract. The
// contract itself lives in src/api/types.ts.

export type {
  Quality,
  Liveness,
  SignalReading,
  LevelResult,
  LatestResponse,
  AlarmEvent,
  Acknowledgement,
  AlarmsResponse,
  TankApiClient,
} from '@/api/types';

/** Counts behind the sensor-health panel. */
export interface SensorHealth {
  temperatureSensors: { healthy: number; total: number };
  levelTransmitters: { healthy: number; total: number };
  levelSwitches: { healthy: number; total: number };
}

export type RecentEventKind = 'reading' | 'alarm_raised' | 'alarm_cleared' | 'alarm_unknown';

export interface RecentEvent {
  id: string;
  timestampUnixMs: number;
  kind: RecentEventKind;
  /** The signal's screen label, not its internal name. */
  signalLabel: string;
  message: string;
}

export interface Tank {
  id: string;
  name: string;
  deviceId: string;
}

export interface Plant {
  id: string;
  name: string;
  tanks: Tank[];
}

/** One point of a trend series. */
export interface TrendPoint {
  timestampUnixMs: number;
  /** Keyed by the series name, e.g. "Upper A". A gap is null, never zero. */
  values: Record<string, number | null>;
}

export type TimeRange = '1H' | '6H' | '24H' | '7D';
