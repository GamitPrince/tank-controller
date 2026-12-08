import { useEffect, useState } from 'react';
import { apiClient } from '@/api/client';
import type { TankApiClient } from '@/api/types';
import type { TimeRange, TrendPoint } from '@/types/index';

export interface TrendState {
  points: TrendPoint[];
  isLoading: boolean;
  /** The message from the last failed fetch, or null. */
  error: string | null;
}

/**
 * The temperature trend for one tank and range, fetched again when either
 * changes or when `refreshNonce` does (the header's refresh control).
 *
 * A failed fetch clears the points: a trend from another range or another
 * tank must not stay on screen under the new one's heading.
 */
export function useTrend(
  tankId: string,
  range: TimeRange,
  refreshNonce = 0,
  client: TankApiClient = apiClient,
): TrendState {
  const [state, setState] = useState<TrendState>({ points: [], isLoading: true, error: null });

  useEffect(() => {
    let active = true;
    setState((previous) => ({ ...previous, isLoading: true }));

    client.getTrend(tankId, range).then(
      (points) => {
        if (active) setState({ points, isLoading: false, error: null });
      },
      (cause: unknown) => {
        if (!active) return;
        const error = cause instanceof Error ? cause.message : 'Could not reach the server';
        setState({ points: [], isLoading: false, error });
      },
    );

    return () => {
      active = false;
    };
  }, [client, range, refreshNonce, tankId]);

  return state;
}
