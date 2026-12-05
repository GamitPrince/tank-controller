// The backend contract, as the dashboard sees it.
//
// Written by hand for this story: generating these from the backend's OpenAPI
// document is deferred (spec [Confirm] 4), so they are a transcription of the
// responses S-084, S-086 and S-091 return, not a generated artefact. When the
// generator lands it replaces this file.

/**
 * How good a reading is. The backend flags a reading rather than replacing or
 * clamping it, so a failed sensor is visible instead of silently filled in.
 */
export type Quality = 'good' | 'failed-sensor' | 'out-of-range' | 'fault' | 'unconfigured';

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

/** Level percent and volume, computed in the cloud from the radar reading. */
export interface LevelResult {
  level_pct: number | null;
  volume_litres: number | null;
}

/** GET /v1/devices/{device_id}/latest */
export interface LatestResponse {
  device_id: string;
  timestamp_unix_ms: number;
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
  signal_id: number;
  value: number;
  state: 'raised' | 'cleared';
  timestamp_unix_ms: number;
  acknowledged: Acknowledgement | null;
}

/** GET /v1/tanks/{tank_id}/alarms */
export interface AlarmsResponse {
  alarms: AlarmEvent[];
  more: boolean;
}

/**
 * The read-only client the screens use. The mock implements it now; the real
 * HTTP client implements the same shape later, so no screen changes.
 *
 * Phase 1 is read-only: there is no method here that writes to a device.
 */
export interface TankApiClient {
  getLatest(deviceId: string): Promise<LatestResponse>;
  getAlarms(tankId: string): Promise<AlarmsResponse>;
}
