/**
 * The tank's alarm events, for the banner at the top of the screen.
 *
 * `GET /v1/tanks/{tank_id}/alarms` answers a window and takes `from` and `to`
 * in Unix seconds (S-091), so this hook asks for the last `windowS` seconds and
 * repeats. Alarms change far less often than readings, so it polls on its own
 * slower schedule rather than riding the latest-values feed.
 *
 * The alarms are advisory reports in the cloud and never an action on the plant
 * (AGENTS.md section 1). Nothing here writes; acknowledging is S-093 and is not
 * part of S-125.
 */

import { useCallback, useEffect, useState } from 'react';

import { ApiError, fetchAlarms } from '../api/tankapiclient';
import type { AlarmEvent, AlarmHistory } from '../api/types';
import { MAX_BACKOFF_MS, backoffMs } from './backoff';

/** How often the banner asks for the alarm list again. */
export const ALARM_POLL_INTERVAL_MS = 15_000;

/** How far back to ask. A shift's worth, so a standing alarm is never missed. */
export const ALARM_WINDOW_S = 12 * 3600;

export interface UseAlarmsOptions {
  /** The tank whose alarms to show. Nothing is fetched while this is null. */
  tankId: number | null;
  token?: string;
  pollIntervalMs?: number;
  windowS?: number;
  /** The clock to take `to` from, in Unix seconds. Injected by the tests. */
  nowS?: () => number;
}

export interface UseAlarmsResult {
  history: AlarmHistory | null;
  /** The alarms standing now: one per threshold, newest event, not `normal`. */
  standing: AlarmEvent[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

const MS_PER_S = 1000;

function unixNow(): number {
  return Math.floor(Date.now() / MS_PER_S);
}

/**
 * The alarms standing now, newest first.
 *
 * The endpoint returns every state change newest first, so a threshold's first
 * appearance is its current state. One that reads `normal` has cleared and is
 * left for the history view; anything else is still standing and goes in the
 * banner (S-125 criterion 6, raised only).
 */
export function standingAlarms(events: readonly AlarmEvent[]): AlarmEvent[] {
  const seen = new Set<number>();
  const standing: AlarmEvent[] = [];
  for (const event of events) {
    if (seen.has(event.threshold_id)) {
      continue;
    }
    seen.add(event.threshold_id);
    if (event.state !== 'normal') {
      standing.push(event);
    }
  }
  return standing;
}

export function useAlarms(options: UseAlarmsOptions): UseAlarmsResult {
  const {
    tankId,
    token,
    pollIntervalMs = ALARM_POLL_INTERVAL_MS,
    windowS = ALARM_WINDOW_S,
    nowS = unixNow,
  } = options;

  const [history, setHistory] = useState<AlarmHistory | null>(null);
  const [loading, setLoading] = useState(tankId !== null);
  const [error, setError] = useState<string | null>(null);
  const [attemptKey, setAttemptKey] = useState(0);

  const refresh = useCallback(() => setAttemptKey((key) => key + 1), []);

  useEffect(() => {
    if (tankId === null) {
      setLoading(false);
      return;
    }

    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const controller = new AbortController();
    let consecutiveFailures = 0;

    const ask = async () => {
      if (stopped) {
        return;
      }
      const to = nowS();
      try {
        const answer = await fetchAlarms(tankId, {
          from: Math.max(0, to - windowS),
          to: to + 1,
          token,
          signal: controller.signal,
        });
        if (stopped) {
          return;
        }
        consecutiveFailures = 0;
        setHistory(answer);
        setError(null);
        setLoading(false);
        timer = setTimeout(ask, pollIntervalMs);
      } catch (reason) {
        if (stopped || controller.signal.aborted) {
          return;
        }
        setLoading(false);
        setError(reason instanceof Error ? reason.message : String(reason));
        if (reason instanceof ApiError && (reason.status === 401 || reason.status === 403)) {
          return;
        }
        consecutiveFailures += 1;
        timer = setTimeout(ask, backoffMs(consecutiveFailures, pollIntervalMs, MAX_BACKOFF_MS));
      }
    };

    setLoading(history === null);
    void ask();

    return () => {
      stopped = true;
      if (timer !== null) {
        clearTimeout(timer);
      }
      controller.abort();
    };
    // `history` is read only to decide whether this is a first load, and
    // including it would restart the poll on every answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tankId, token, pollIntervalMs, windowS, attemptKey, nowS]);

  return {
    history,
    standing: history === null ? [] : standingAlarms(history.events),
    loading,
    error,
    refresh,
  };
}
