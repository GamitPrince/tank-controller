import type { TimeRange, TrendPoint } from '@/types/index';

// The backend contract, as the dashboard sees it.
//
// Written by hand: generating types from the backend's OpenAPI document is
// deferred (S-127 [Confirm] 4). These are the shapes the screens read. The
// backend's own responses differ in names and units; the real client adapts
// them to these in src/api/adapt.ts (S-137), so the screens see one shape
// whichever client is in use.

/**
 * How good a reading is. The backend flags a reading rather than replacing or
 * clamping it, so a failed sensor is visible instead of silently filled in.
 * `stale` is the device's own flag that it did not refresh the reading (S-137).
 */
export type Quality =
  | 'good'
  | 'stale'
  | 'failed-sensor'
  | 'out-of-range'
  | 'fault'
  | 'unconfigured';

/**
 * Whether a reading is current, judged against the server clock (S-083).
 * `time-unknown` means the device had not learnt the time when it took the
 * reading, so its age cannot be worked out.
 */
export type Liveness = 'live' | 'stale' | 'time-unknown';

export interface SignalReading {
  /** null when the signal is unconfigured or the reading was dropped. */
  value: number | boolean | null;
  quality: Quality;
  /** Age against the server clock; null when liveness is time-unknown. */
  age_ms: number | null;
  liveness: Liveness;
  unit: string;
}

/** Why the cloud did or did not compute a level (S-086); figures only when `ok`. */
export type LevelStatus =
  | 'ok'
  | 'fault'
  | 'out_of_range'
  | 'stale'
  | 'time_unknown'
  | 'unconfigured'
  | 'no_reading';

/** Level percent and volume, computed in the cloud from the radar reading. */
export interface LevelResult {
  level_pct: number | null;
  volume_litres: number | null;
  /** Set by the real client; the fixtures leave it out. */
  status?: LevelStatus;
}

/** GET /v1/devices/{device_id}/latest */
export interface LatestResponse {
  device_id: string;
  /** The newest timed scan; null when the device has none with a known time. */
  timestamp_unix_ms: number | null;
  signals: Record<number, SignalReading>;
  level: LevelResult;
}

export interface Acknowledgement {
  sub: string;
  role: string;
  timestamp_unix_ms: number;
  note: string | null;
}

export interface AlarmEvent {
  event_id: number;
  /** The threshold the event belongs to; events of one threshold form one alarm. */
  threshold_id?: number;
  signal_id: number;
  /** null when the alarm could not be judged; never a substitute figure. */
  value: number | null;
  /**
   * `cannot-evaluate` means the backend had no usable value to judge (S-089).
   * It is a standing condition, never a cleared one.
   */
  state: AlarmState;
  /** Why the alarm could not be judged, when it could not. */
  reason?: string | null;
  timestamp_unix_ms: number;
  acknowledged: Acknowledgement | null;
}

export type AlarmState = 'raised' | 'cleared' | 'cannot-evaluate';

/** GET /v1/tanks/{tank_id}/alarms */
export interface AlarmsResponse {
  alarms: AlarmEvent[];
  more: boolean;
}

/**
 * The read-only client the screens use. The mock and the real HTTP
 * client (S-137, src/api/http.ts) both implement it, so no screen changes.
 *
 * Phase 1 is read-only: there is no method here that writes to a device.
 */
export interface TankApiClient {
  getLatest(deviceId: string): Promise<LatestResponse>;
  getAlarms(tankId: string): Promise<AlarmsResponse>;
  /** The six PT100s over a range, oldest first; a gap is null, never zero. */
  getTrend(tankId: string, range: TimeRange): Promise<TrendPoint[]>;
}
