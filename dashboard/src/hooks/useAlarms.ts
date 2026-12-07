import { useEffect, useState } from 'react';
import { mockClient } from '@/api/mock';
import type { AlarmEvent, TankApiClient } from '@/api/types';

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
  client: TankApiClient = mockClient,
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

/** Alarms still standing, which is what a count on the main screen means. */
export function raisedAlarms(alarms: AlarmEvent[]): AlarmEvent[] {
  return alarms.filter((alarm) => alarm.state === 'raised');
}
