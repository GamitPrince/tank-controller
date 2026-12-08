import { useEffect, useState } from 'react';
import { apiClient, apiConfig } from '@/api/client';
import type { LatestResponse, TankApiClient } from '@/api/types';

/**
 * How often the newest values are fetched: fast against the mock, every 5 s
 * against the backend unless VITE_POLL_INTERVAL_MS says otherwise.
 *
 * ADR-0008 settles on server-sent events with polling as the fallback. This
 * is the polling path; the backend has no event stream yet (S-137 [Confirm]
 * 2), and because both would sit behind this hook no screen has to change.
 */
export const POLL_INTERVAL_MS = apiConfig.pollIntervalMs;

export interface LatestDataState {
  latest: LatestResponse | null;
  /** True until the first response arrives. */
  isLoading: boolean;
  /** The message from the last failed fetch, or null. */
  error: string | null;
}

export function useLatestData(
  deviceId: string,
  client: TankApiClient = apiClient,
  intervalMs: number = POLL_INTERVAL_MS,
): LatestDataState {
  const [state, setState] = useState<LatestDataState>({
    latest: null,
    isLoading: true,
    error: null,
  });

  useEffect(() => {
    let active = true;

    async function fetchLatest(): Promise<void> {
      try {
        const latest = await client.getLatest(deviceId);
        if (!active) return;
        setState({ latest, isLoading: false, error: null });
      } catch (cause) {
        if (!active) return;
        // The last good reading is kept on screen, but the error is reported
        // alongside it: a failed fetch must not read as a fresh value.
        setState((previous) => ({
          latest: previous.latest,
          isLoading: false,
          error: cause instanceof Error ? cause.message : 'Could not reach the server',
        }));
      }
    }

    void fetchLatest();
    const timer = setInterval(() => void fetchLatest(), intervalMs);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [client, deviceId, intervalMs]);

  return state;
}
