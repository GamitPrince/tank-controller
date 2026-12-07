import { useEffect, useState } from 'react';
import { mockClient } from '@/api/mock';
import type { LatestResponse } from '@/api/types';

interface SensorDataState {
  loading: boolean;
  error: string | null;
  data: LatestResponse | null;
  lastUpdate: number; // unix ms
}

export function useSensorData(deviceId: string): SensorDataState {
  const [state, setState] = useState<SensorDataState>({
    loading: true,
    error: null,
    data: null,
    lastUpdate: Date.now(),
  });

  useEffect(() => {
    if (!deviceId) {
      setState({
        loading: false,
        error: 'No device ID',
        data: null,
        lastUpdate: Date.now(),
      });
      return;
    }

    const fetchData = async () => {
      try {
        const data = await mockClient.getLatest(deviceId);
        setState({
          loading: false,
          error: null,
          data,
          lastUpdate: data.timestamp_unix_ms,
        });
      } catch (err) {
        setState((prev) => ({
          ...prev,
          loading: false,
          error: err instanceof Error ? err.message : 'Failed to fetch data',
        }));
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 1000); // Poll every 1s

    return () => clearInterval(interval);
  }, [deviceId]);

  return state;
}
