import { useEffect, useState } from 'react';
import { mockClient } from '@/api/mock';
import type { LatestData } from '@/types/index';

interface SensorDataState {
  loading: boolean;
  error: string | null;
  data: LatestData | null;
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
        const data = await mockClient.getLatestData(deviceId);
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
