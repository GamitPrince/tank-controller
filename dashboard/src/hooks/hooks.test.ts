import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useLatestData } from './useLatestData';
import { alarmBadge, raisedAlarms, useAlarms } from './useAlarms';
import { useTrend } from './useTrend';
import { createMockClient } from '@/api/mock';
import { buildAlarms } from '@/api/fixtures';
import { SignalId, signals } from '@/signals/catalog';
import { FIXED_NOW } from '@/test/render';
import type { AlarmEvent, AlarmsResponse, LatestResponse, TankApiClient } from '@/api/types';

function fixedClient(): TankApiClient {
  return createMockClient({ now: () => FIXED_NOW });
}

describe('useLatestData', () => {
  it('reports that it is loading before the first response', () => {
    const { result } = renderHook(() => useLatestData('frdm-test-0001', fixedClient()));
    expect(result.current.isLoading).toBe(true);
    expect(result.current.latest).toBeNull();
  });

  it('returns every signal once the first response arrives', async () => {
    const { result } = renderHook(() => useLatestData('frdm-test-0001', fixedClient()));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(Object.keys(result.current.latest?.signals ?? {})).toHaveLength(signals.length);
    expect(result.current.error).toBeNull();
  });

  it('fetches again on each tick of the timer', async () => {
    vi.useFakeTimers();
    const client = fixedClient();
    const getLatest = vi.spyOn(client, 'getLatest');

    renderHook(() => useLatestData('frdm-test-0001', client, 200));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(getLatest).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(getLatest).toHaveBeenCalledTimes(4);
  });

  it('stops fetching once it is taken off the screen', async () => {
    vi.useFakeTimers();
    const client = fixedClient();
    const getLatest = vi.spyOn(client, 'getLatest');

    const { unmount } = renderHook(() => useLatestData('frdm-test-0001', client, 200));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    const callsBefore = getLatest.mock.calls.length;

    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(getLatest).toHaveBeenCalledTimes(callsBefore);
  });

  it('fetches the device it is asked for, and refetches when that changes', async () => {
    const client = fixedClient();
    const getLatest = vi.spyOn(client, 'getLatest');

    const { result, rerender } = renderHook(
      ({ deviceId }: { deviceId: string }) => useLatestData(deviceId, client),
      { initialProps: { deviceId: 'frdm-pilot-0001' } },
    );

    await waitFor(() => expect(result.current.latest?.device_id).toBe('frdm-pilot-0001'));

    rerender({ deviceId: 'frdm-pilot-0002' });
    await waitFor(() => expect(result.current.latest?.device_id).toBe('frdm-pilot-0002'));
    expect(getLatest).toHaveBeenCalledWith('frdm-pilot-0002');
  });

  // A failed fetch must not read as a fresh value. The last reading stays on
  // screen, but the error goes with it so the screen can say what happened.
  it('keeps the last reading and reports the error when a fetch fails', async () => {
    const client = fixedClient();
    const { result } = renderHook(() => useLatestData('frdm-test-0001', client, 50));

    await waitFor(() => expect(result.current.latest).not.toBeNull());
    const before = result.current.latest;

    vi.spyOn(client, 'getLatest').mockRejectedValue(new Error('Network is down'));
    await waitFor(() => expect(result.current.error).toBe('Network is down'));

    expect(result.current.latest).toEqual(before);
    expect(result.current.isLoading).toBe(false);
  });

  it('reports a thrown non-error as a readable message', async () => {
    const client: TankApiClient = {
      getLatest: () => Promise.reject('no'),
      getAlarms: () => Promise.resolve({ alarms: [], more: false }),
      getTrend: () => Promise.resolve([]),
    };

    const { result } = renderHook(() => useLatestData('frdm-test-0001', client, 50));
    await waitFor(() => expect(result.current.error).toBe('Could not reach the server'));
  });
});

describe('useAlarms', () => {
  it('returns the alarm list once it arrives', async () => {
    const { result } = renderHook(() => useAlarms('tank-1', fixedClient()));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.alarms.length).toBeGreaterThan(0);
    expect(result.current.more).toBe(false);
  });

  it('reports every row state the history can return', async () => {
    const { result } = renderHook(() => useAlarms('tank-1', fixedClient()));
    await waitFor(() => expect(result.current.alarms.length).toBeGreaterThan(0));

    const { alarms } = result.current;
    expect(alarms.some((a) => a.state === 'raised')).toBe(true);
    expect(alarms.some((a) => a.state === 'cleared')).toBe(true);
    expect(alarms.some((a) => a.acknowledged !== null)).toBe(true);
  });

  it('polls on its own, slower timer', async () => {
    vi.useFakeTimers();
    const client = fixedClient();
    const getAlarms = vi.spyOn(client, 'getAlarms');

    renderHook(() => useAlarms('tank-1', client, 5_000));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(getAlarms).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(getAlarms).toHaveBeenCalledTimes(3);
  });

  it('refetches when the tank changes', async () => {
    const client = fixedClient();
    const getAlarms = vi.spyOn(client, 'getAlarms');

    const { rerender } = renderHook(
      ({ tankId }: { tankId: string }) => useAlarms(tankId, client),
      { initialProps: { tankId: 'tank-1' } },
    );
    await waitFor(() => expect(getAlarms).toHaveBeenCalledWith('tank-1'));

    rerender({ tankId: 'tank-2' });
    await waitFor(() => expect(getAlarms).toHaveBeenCalledWith('tank-2'));
  });

  it('reports a failed fetch', async () => {
    const client = fixedClient();
    vi.spyOn(client, 'getAlarms').mockRejectedValue(new Error('Gateway timeout'));

    const { result } = renderHook(() => useAlarms('tank-1', client, 50));
    await waitFor(() => expect(result.current.error).toBe('Gateway timeout'));
    expect(result.current.isLoading).toBe(false);
  });

  it('reports a thrown non-error as a readable message', async () => {
    const client: TankApiClient = {
      getLatest: () => Promise.resolve({} as LatestResponse),
      getAlarms: () => Promise.reject('no'),
      getTrend: () => Promise.resolve([]),
    };

    const { result } = renderHook(() => useAlarms('tank-1', client, 50));
    await waitFor(() => expect(result.current.error).toBe('Could not reach the server'));
  });

  it('stops polling once it is taken off the screen', async () => {
    vi.useFakeTimers();
    const client = fixedClient();
    const getAlarms = vi.spyOn(client, 'getAlarms');

    const { unmount } = renderHook(() => useAlarms('tank-1', client, 100));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    const callsBefore = getAlarms.mock.calls.length;

    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(getAlarms).toHaveBeenCalledTimes(callsBefore);
  });

  it('passes an empty list through without inventing rows', async () => {
    const empty: AlarmsResponse = { alarms: [], more: false };
    const client: TankApiClient = {
      getLatest: () => Promise.resolve({} as LatestResponse),
      getAlarms: () => Promise.resolve(empty),
      getTrend: () => Promise.resolve([]),
    };

    const { result } = renderHook(() => useAlarms('tank-1', client));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.alarms).toEqual([]);
  });
});

describe('raisedAlarms', () => {
  // A count on the headline row means what is standing now, not how much
  // has ever happened.
  it('keeps only the alarms that are still standing', () => {
    const standing = raisedAlarms(buildAlarms(FIXED_NOW));
    expect(standing).toHaveLength(1);
    expect(standing[0].signal_id).toBe(SignalId.AlarmLevelPressureLow);
  });

  it('returns nothing for an empty list', () => {
    expect(raisedAlarms([])).toEqual([]);
  });

  const alarm = (
    event_id: number,
    state: AlarmEvent['state'],
    at: number,
    threshold_id?: number,
  ): AlarmEvent =>
    ({
      event_id,
      threshold_id,
      signal_id: SignalId.TempMiddleA,
      value: null,
      state,
      timestamp_unix_ms: at,
      acknowledged: null,
    }) as AlarmEvent;

  // The history keeps every change: a raised event later cleared is not standing.
  it('judges each alarm by its newest event only', () => {
    const history = [alarm(2, 'cleared', 200, 1), alarm(1, 'raised', 100, 1), alarm(3, 'raised', 150, 2)];
    expect(raisedAlarms(history).map((a) => a.event_id)).toEqual([3]);
  });

  it('counts an alarm that cannot be evaluated as standing, never as cleared', () => {
    expect(raisedAlarms([alarm(4, 'cannot-evaluate', 100, 1)])).toHaveLength(1);
  });
});

describe('alarmBadge', () => {
  it('names each state in words beside its colour', () => {
    expect(alarmBadge('raised')).toEqual({ state: 'fault', word: 'Raised' });
    expect(alarmBadge('cleared')).toEqual({ state: 'good', word: 'Cleared' });
    expect(alarmBadge('cannot-evaluate')).toEqual({ state: 'unknown', word: 'Cannot evaluate' });
  });
});

describe('useTrend', () => {
  it('fetches the range it is given', async () => {
    const client = fixedClient();
    const getTrend = vi.spyOn(client, 'getTrend');
    const { result, rerender } = renderHook(({ range }) => useTrend('tank-1', range, 0, client), {
      initialProps: { range: '1H' as const as '1H' | '6H' },
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.points.length).toBeGreaterThan(0);

    rerender({ range: '6H' });
    await waitFor(() => expect(getTrend).toHaveBeenLastCalledWith('tank-1', '6H'));
  });

  it('clears the points and reports the error when a fetch fails', async () => {
    const client = fixedClient();
    const { result, rerender } = renderHook(({ nonce }) => useTrend('tank-1', '1H', nonce, client), {
      initialProps: { nonce: 0 },
    });
    await waitFor(() => expect(result.current.points.length).toBeGreaterThan(0));

    vi.spyOn(client, 'getTrend').mockRejectedValue(new Error('Not available yet for this range'));
    rerender({ nonce: 1 });
    await waitFor(() => expect(result.current.error).toBe('Not available yet for this range'));
    expect(result.current.points).toEqual([]);
  });

  it('reports a thrown non-error as a readable message', async () => {
    const client = fixedClient();
    vi.spyOn(client, 'getTrend').mockRejectedValue('no');
    const { result } = renderHook(() => useTrend('tank-1', '1H', 0, client));
    await waitFor(() => expect(result.current.error).toBe('Could not reach the server'));
  });
});
