import { renderHook, waitFor } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TANK_ID, jsonResponse, makeAlarmEvent, makeAlarmHistory } from '../../test/fixtures';
import { ALARM_POLL_INTERVAL_MS, standingAlarms, useAlarms } from '../useAlarms';

describe('standingAlarms', () => {
  it('keeps a threshold whose newest event is not normal', () => {
    const events = [makeAlarmEvent({ id: 2, threshold_id: 11, state: 'high' })];
    expect(standingAlarms(events).map((event) => event.id)).toEqual([2]);
  });

  it('drops a threshold that has cleared', () => {
    // Newest first, as the endpoint answers: the clear is the current state.
    const events = [
      makeAlarmEvent({ id: 3, threshold_id: 11, state: 'normal' }),
      makeAlarmEvent({ id: 2, threshold_id: 11, state: 'high' }),
    ];
    expect(standingAlarms(events)).toEqual([]);
  });

  it('judges each threshold on its own newest event', () => {
    const events = [
      makeAlarmEvent({ id: 5, threshold_id: 11, state: 'normal' }),
      makeAlarmEvent({ id: 4, threshold_id: 12, state: 'low' }),
      makeAlarmEvent({ id: 3, threshold_id: 11, state: 'high' }),
      makeAlarmEvent({ id: 2, threshold_id: 12, state: 'normal' }),
    ];
    expect(standingAlarms(events).map((event) => event.threshold_id)).toEqual([12]);
  });

  it('counts a value the cloud could not judge as standing, not as healthy', () => {
    const events = [
      makeAlarmEvent({ id: 2, state: 'cannot_evaluate', value: null, reason: 'fault' }),
    ];
    expect(standingAlarms(events)).toHaveLength(1);
  });

  it('has nothing to show for an empty list', () => {
    expect(standingAlarms([])).toEqual([]);
  });
});

describe('useAlarms', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks for the tank alarms over a window ending now', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeAlarmHistory()));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() =>
      useAlarms({ tankId: TANK_ID, nowS: () => 1_800_000_000 }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    const [url] = fetchSpy.mock.calls[0] as [string];
    expect(url).toContain(`/v1/tanks/${TANK_ID}/alarms`);
    expect(url).toContain('from=1799956800');
    expect(url).toContain('to=1800000001');
  });

  it('reports the alarms standing now', async () => {
    const history = makeAlarmHistory([
      makeAlarmEvent({ id: 9, threshold_id: 11, state: 'high' }),
      makeAlarmEvent({ id: 8, threshold_id: 12, state: 'normal' }),
    ]);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(history)));

    const { result } = renderHook(() => useAlarms({ tankId: TANK_ID }));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.standing.map((event) => event.id)).toEqual([9]);
    expect(result.current.history?.events).toHaveLength(2);
  });

  it('asks again on its own schedule', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeAlarmHistory()));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() => useAlarms({ tankId: TANK_ID }));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ALARM_POLL_INTERVAL_MS);
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('reports a failure and keeps retrying with backoff', async () => {
    const fetchSpy = vi.fn().mockRejectedValue(new TypeError('network down'));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() => useAlarms({ tankId: TANK_ID }));
    await waitFor(() => expect(result.current.error).toContain('network down'));
    expect(result.current.standing).toEqual([]);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ALARM_POLL_INTERVAL_MS);
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('stops retrying once the session has ended', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse({ detail: 'no' }, 401));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() => useAlarms({ tankId: TANK_ID }));
    await waitFor(() => expect(result.current.error).not.toBeNull());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ALARM_POLL_INTERVAL_MS * 5);
    });

    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it('fetches nothing while there is no tank', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() => useAlarms({ tankId: null }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ALARM_POLL_INTERVAL_MS);
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    expect(result.current.standing).toEqual([]);
  });

  it('asks again at once when told to refresh', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeAlarmHistory()));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() => useAlarms({ tankId: TANK_ID }));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      result.current.refresh();
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('stops asking once the screen goes away', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeAlarmHistory()));
    vi.stubGlobal('fetch', fetchSpy);

    const { result, unmount } = renderHook(() => useAlarms({ tankId: TANK_ID }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ALARM_POLL_INTERVAL_MS * 3);
    });

    expect(fetchSpy).toHaveBeenCalledOnce();
  });
});
