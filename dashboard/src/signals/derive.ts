// Panel figures worked out from what the backend did send (S-137 [Confirm] 5).
//
// The backend has no sensor-health or recent-events endpoint. Rather than
// show fixture figures next to real readings, both panels are derived here
// from the latest values and the alarm history, so whatever client is in use,
// every figure on the screen comes from the same data.

import { signalById, signalsInGroup, SignalId, temperatureIds } from './catalog';
import type { AlarmEvent, LatestResponse } from '@/api/types';
import type { RecentEvent, RecentEventKind, SensorHealth } from '@/types/index';

const LEVEL_TRANSMITTER_IDS: readonly number[] = [
  SignalId.LevelRadarLoopCurrent,
  SignalId.LevelPressureLoopCurrent,
];
const LEVEL_SWITCH_IDS: readonly number[] = signalsInGroup('safety_chain').map((s) => s.id);

/** How many recent events the panel lists. */
export const RECENT_EVENT_COUNT = 6;

function count(
  latest: LatestResponse | null,
  ids: readonly number[],
): { healthy: number; total: number } {
  // Healthy means a good reading that is current. A missing, stale or
  // time-unknown reading is not counted healthy, whatever it last said.
  const healthy = ids.filter((id) => {
    const reading = latest?.signals[id];
    return reading?.quality === 'good' && reading.liveness === 'live';
  }).length;
  return { healthy, total: ids.length };
}

export function sensorHealthFrom(latest: LatestResponse | null): SensorHealth {
  return {
    temperatureSensors: count(latest, temperatureIds),
    levelTransmitters: count(latest, LEVEL_TRANSMITTER_IDS),
    levelSwitches: count(latest, LEVEL_SWITCH_IDS),
  };
}

const KIND_FOR_STATE: Record<AlarmEvent['state'], RecentEventKind> = {
  raised: 'alarm_raised',
  cleared: 'alarm_cleared',
  'cannot-evaluate': 'alarm_unknown',
};

function message(alarm: AlarmEvent): string {
  if (alarm.state === 'cannot-evaluate') {
    return alarm.reason ? `Cannot evaluate (${alarm.reason.replace(/_/g, ' ')})` : 'Cannot evaluate';
  }
  const base = alarm.state === 'raised' ? 'Alarm raised' : 'Alarm cleared';
  return alarm.acknowledged ? `${base}, acknowledged by ${alarm.acknowledged.role}` : base;
}

/** The newest alarm events, newest first, as the recent-events panel lists them. */
export function recentEventsFrom(alarms: readonly AlarmEvent[]): RecentEvent[] {
  return [...alarms]
    .sort((a, b) => b.timestamp_unix_ms - a.timestamp_unix_ms)
    .slice(0, RECENT_EVENT_COUNT)
    .map((alarm) => ({
      id: `alarm-${alarm.event_id}`,
      timestampUnixMs: alarm.timestamp_unix_ms,
      kind: KIND_FOR_STATE[alarm.state],
      signalLabel: signalById(alarm.signal_id)?.label ?? String(alarm.signal_id),
      message: message(alarm),
    }));
}
