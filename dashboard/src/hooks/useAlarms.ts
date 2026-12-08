import { useEffect, useState } from 'react';
import { apiClient } from '@/api/client';
import type { AlarmEvent, TankApiClient } from '@/api/types';
import type { SignalState } from '@/theme/colors';

/**
 * Alarms change far less often than readings do, so they are fetched on a
 * slower timer than the values on the main screen.
 */
export const ALARM_POLL_INTERVAL_MS = 5_000;

export interface AlarmsState {
  alarms: AlarmEvent[];
  /** True when the backend has more history than it returned. */
  more: boolean;
  isLoading: boolean;
  error: string | null;
}

export function useAlarms(
  tankId: string,
  client: TankApiClient = apiClient,
  intervalMs: number = ALARM_POLL_INTERVAL_MS,
): AlarmsState {
  const [state, setState] = useState<AlarmsState>({
    alarms: [],
    more: false,
    isLoading: true,
    error: null,
  });

  useEffect(() => {
    let active = true;

    async function fetchAlarms(): Promise<void> {
      try {
        const response = await client.getAlarms(tankId);
        if (!active) return;
        setState({
          alarms: response.alarms,
          more: response.more,
          isLoading: false,
          error: null,
        });
      } catch (cause) {
        if (!active) return;
        setState((previous) => ({
          ...previous,
          isLoading: false,
          error: cause instanceof Error ? cause.message : 'Could not reach the server',
        }));
      }
    }

    void fetchAlarms();
    const timer = setInterval(() => void fetchAlarms(), intervalMs);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [client, intervalMs, tankId]);

  return state;
}

/**
 * Alarms still standing, which is what a count on the main screen means.
 *
 * The history holds every change, so an alarm raised and later cleared has
 * two events. Only each alarm's newest event says where it stands now: an
 * alarm stands when that event is raised, or could not be evaluated (S-137
 * [Confirm] 4), which is never read as cleared. An alarm is one threshold;
 * events without a threshold id are grouped by signal.
 */
export function raisedAlarms(alarms: AlarmEvent[]): AlarmEvent[] {
  const newest = new Map<string, AlarmEvent>();
  for (const alarm of alarms) {
    const key = alarm.threshold_id === undefined ? `s${alarm.signal_id}` : `t${alarm.threshold_id}`;
    const seen = newest.get(key);
    if (!seen || alarm.timestamp_unix_ms > seen.timestamp_unix_ms) newest.set(key, alarm);
  }
  return [...newest.values()].filter((alarm) => alarm.state !== 'cleared');
}

const ALARM_BADGES: Record<AlarmEvent['state'], { state: SignalState; word: string }> = {
  raised: { state: 'fault', word: 'Raised' },
  cleared: { state: 'good', word: 'Cleared' },
  'cannot-evaluate': { state: 'unknown', word: 'Cannot evaluate' },
};

/** How an alarm event's state is shown: a colour and the word beside it. */
export function alarmBadge(state: AlarmEvent['state']): { state: SignalState; word: string } {
  return ALARM_BADGES[state];
}
