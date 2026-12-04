/**
 * The shapes the backend returns, mirroring its Pydantic models.
 *
 * Written by hand for S-125. ADR-0008 wants these generated from the backend's
 * OpenAPI document instead, which needs the backend running in CI; that is its
 * own story and is not done here. [Confirm]
 */

/** `tankapi.liveness.Liveness`: whether a value is current by the server clock. */
export type Liveness = 'live' | 'stale' | 'time-unknown';

/** `tankapi.records.Quality`, lower-cased as `QualityName` sends it. */
export type Quality = 'good' | 'stale' | 'out_of_range' | 'fault' | 'unconfigured';

/** `tankapi.tank_level.LevelState`: why the level figures are there or not. */
export type LevelState =
  'ok' | 'fault' | 'out_of_range' | 'stale' | 'time_unknown' | 'unconfigured' | 'no_reading';

/** `tankapi.auth.Role`: the four ADR-0008 roles. */
export type Role = 'operator' | 'maintenance' | 'admin' | 'service';

/** `tankapi.latest.LatestValue`: one signal's newest reading. */
export interface LatestValue {
  signal_id: number;
  /** The scan's Unix time in seconds. */
  t: number;
  boot_id: string;
  sequence: number;
  signal_list_version: number;
  quality: Quality;
  age_ms: number;
  /** Null exactly when the quality carries no value (fault, unconfigured). */
  value: number | boolean | null;
  liveness: Liveness;
}

/** `tankapi.tank_level.TankLevel`: computed on read from the newest radar reading. */
export interface TankLevel {
  status: LevelState;
  t?: number | null;
  quality?: Quality | null;
  age_ms?: number | null;
  liveness?: Liveness | null;
  level_mm?: number | null;
  level_percent?: number | null;
  volume_l?: number | null;
  table_version?: number | null;
  calculation_version: number;
}

/** `tankapi.latest.Latest`: the body of `GET /v1/devices/{device_id}/latest`. */
export interface Latest {
  device_id: string;
  /** Unix seconds the liveness was judged against. */
  server_time: number;
  /** Whether the device's newest scan is current. */
  device: Liveness;
  last_t: number | null;
  values: LatestValue[];
  level: TankLevel;
}

export type Measure = 'signal' | 'level_percent';
export type Direction = 'high' | 'low';
export type AlarmClass = 'critical' | 'warning' | 'advisory';
export type AlarmState = 'normal' | 'high' | 'low' | 'cannot_evaluate';

/** `tankapi.alarm_rules.Unavailable`: why a value could not be judged. */
export type Unavailable =
  'no_reading' | 'fault' | 'unconfigured' | 'stale' | 'time_unknown' | 'out_of_range';

/** `tankapi.alarm_history.Acknowledged`. */
export interface Acknowledged {
  subject: string;
  role: Role;
  /** The server's Unix time in milliseconds. */
  at: number;
  note: string | null;
}

/** `tankapi.alarm_history.AlarmEvent`: one change of an alarm's state. */
export interface AlarmEvent {
  id: number;
  /** The scan's Unix time in seconds. */
  t: number;
  threshold_id: number;
  measure: Measure;
  signal_id: number;
  direction: Direction;
  alarm_class: AlarmClass;
  limit: number;
  deadband: number;
  state: AlarmState;
  /** Set exactly when `value` is null. */
  reason: Unavailable | null;
  value: number | null;
  quality: Quality | null;
  acknowledged: Acknowledged | null;
}

/** `tankapi.alarm_history.AlarmHistory`, newest first. */
export interface AlarmHistory {
  tank_id: number;
  /** Serialised as `from`; Unix seconds, included. */
  from: number;
  /** Serialised as `to`; Unix seconds, excluded. */
  to: number;
  events: AlarmEvent[];
  more: boolean;
  untimed: number;
}

/**
 * An alarm is standing when its newest event for a threshold is not `normal`.
 * `cannot_evaluate` counts: a value the cloud could not judge is not a healthy
 * one, and the operator is told so rather than shown nothing.
 */
export function isStanding(event: AlarmEvent): boolean {
  return event.state !== 'normal';
}
