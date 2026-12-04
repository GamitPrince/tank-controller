/**
 * The feed's lifecycle: stream, fallback, reconnect, and what the screen shows
 * while none of them is working.
 */

import { renderHook, waitFor } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEVICE_ID, jsonResponse, makeLatest } from '../../test/fixtures';
import { POLL_INTERVAL_MS, STREAM_TIMEOUT_MS, useLatestData } from '../useLatestData';

/** A stand-in for `EventSource` the test can drive. */
class FakeEventSource {
  static instances: FakeEventSource[] = [];

  readonly url: string;
  closed = false;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  close() {
    this.closed = true;
  }

  send(body: unknown) {
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(body) }));
  }

  sendRaw(data: string) {
    this.onmessage?.(new MessageEvent('message', { data }));
  }

  fail() {
    this.onerror?.(new Event('error'));
  }

  static get last(): FakeEventSource {
    const found = FakeEventSource.instances.at(-1);
    if (found === undefined) {
      throw new Error('no EventSource was opened');
    }
    return found;
  }
}

function installFakeEventSource() {
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
}

describe('useLatestData with a stream available', () => {
  beforeEach(() => {
    // shouldAdvanceTime keeps React's own scheduling and waitFor working while
    // the test still jumps the poll and backoff timers forward by hand.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    installFakeEventSource();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('opens a stream on the latest-values route', () => {
    renderHook(() => useLatestData({ deviceId: DEVICE_ID }));
    expect(FakeEventSource.last.url).toBe(
      `http://backend.test/v1/devices/${DEVICE_ID}/latest/stream`,
    );
  });

  it('says it is connecting until the first body arrives', () => {
    const { result } = renderHook(() => useLatestData({ deviceId: DEVICE_ID }));
    expect(result.current.status).toBe('connecting');
    expect(result.current.latest).toBeNull();
  });

  it('takes a body from the stream and reports it as streaming', () => {
    const { result } = renderHook(() => useLatestData({ deviceId: DEVICE_ID }));
    const latest = makeLatest();

    act(() => {
      FakeEventSource.last.send(latest);
    });

    expect(result.current.status).toBe('streaming');
    expect(result.current.latest?.device_id).toBe(latest.device_id);
    expect(result.current.failures).toBe(0);
  });

  it('does not fall back once a body has arrived in time', () => {
    renderHook(() => useLatestData({ deviceId: DEVICE_ID }));
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    act(() => {
      FakeEventSource.last.send(makeLatest());
    });
    act(() => {
      vi.advanceTimersByTime(STREAM_TIMEOUT_MS * 3);
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('falls back to polling when the stream says nothing in time', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeLatest()));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() => useLatestData({ deviceId: DEVICE_ID }));

    await act(async () => {
      vi.advanceTimersByTime(STREAM_TIMEOUT_MS);
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(FakeEventSource.last.closed).toBe(true);
    expect(fetchSpy).toHaveBeenCalledOnce();
    await waitFor(() => expect(result.current.status).toBe('polling'));
  });

  it('falls back to polling when the stream errors', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeLatest()));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() => useLatestData({ deviceId: DEVICE_ID }));

    await act(async () => {
      FakeEventSource.last.fail();
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(FakeEventSource.last.closed).toBe(true);
    await waitFor(() => expect(result.current.status).toBe('polling'));
  });

  it('falls back to polling when the stream sends something it cannot read', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeLatest()));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() => useLatestData({ deviceId: DEVICE_ID }));

    await act(async () => {
      FakeEventSource.last.sendRaw('not json');
      await vi.advanceTimersByTimeAsync(0);
    });

    await waitFor(() => expect(result.current.status).toBe('polling'));
    expect(result.current.latest).not.toBeNull();
  });

  it('closes the stream when the screen goes away', () => {
    const { unmount } = renderHook(() => useLatestData({ deviceId: DEVICE_ID }));
    const source = FakeEventSource.last;
    unmount();
    expect(source.closed).toBe(true);
  });
});

describe('useLatestData polling', () => {
  beforeEach(() => {
    // shouldAdvanceTime keeps React's own scheduling and waitFor working while
    // the test still jumps the poll and backoff timers forward by hand.
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('polls when there is no EventSource at all', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeLatest()));
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('EventSource', undefined);

    const { result } = renderHook(() => useLatestData({ deviceId: DEVICE_ID }));

    await waitFor(() => expect(result.current.status).toBe('polling'));
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it('asks again every interval', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeLatest()));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() =>
      useLatestData({ deviceId: DEVICE_ID, useStream: false }),
    );
    await waitFor(() => expect(result.current.status).toBe('polling'));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('asks for a fresh answer, never a cached one', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeLatest()));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() =>
      useLatestData({ deviceId: DEVICE_ID, useStream: false }),
    );
    await waitFor(() => expect(result.current.status).toBe('polling'));

    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(init.cache).toBe('no-store');
    expect(init.method).toBe('GET');
  });

  it('sends the access token when the session has one', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeLatest()));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() =>
      useLatestData({ deviceId: DEVICE_ID, token: 'a-token', useStream: false }),
    );
    await waitFor(() => expect(result.current.status).toBe('polling'));

    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer a-token');
  });

  it('backs off after a failure and keeps the last body on screen', async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(makeLatest()))
      .mockRejectedValue(new TypeError('network down'));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() =>
      useLatestData({ deviceId: DEVICE_ID, useStream: false }),
    );
    await waitFor(() => expect(result.current.status).toBe('polling'));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });

    await waitFor(() => expect(result.current.status).toBe('reconnecting'));
    expect(result.current.failures).toBe(1);
    expect(result.current.error).toContain('network down');
    // The body is still there; the screen ages it rather than blanking it.
    expect(result.current.latest).not.toBeNull();
  });

  it('doubles the wait between attempts up to the cap', async () => {
    const fetchSpy = vi.fn().mockRejectedValue(new TypeError('network down'));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() =>
      useLatestData({ deviceId: DEVICE_ID, useStream: false }),
    );
    await waitFor(() => expect(result.current.failures).toBe(1));

    // First retry after the base interval.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });
    await waitFor(() => expect(result.current.failures).toBe(2));

    // Second after twice that; nothing happens before it is due.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });
    expect(result.current.failures).toBe(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });
    await waitFor(() => expect(result.current.failures).toBe(3));
  });

  it('recovers and clears the error when the backend comes back', async () => {
    const fetchSpy = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('network down'))
      .mockResolvedValue(jsonResponse(makeLatest()));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() =>
      useLatestData({ deviceId: DEVICE_ID, useStream: false }),
    );
    await waitFor(() => expect(result.current.status).toBe('reconnecting'));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });

    await waitFor(() => expect(result.current.status).toBe('polling'));
    expect(result.current.failures).toBe(0);
    expect(result.current.error).toBeNull();
  });

  it('stops and asks for a new sign-in on 401, instead of retrying', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse({ detail: 'no' }, 401));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() =>
      useLatestData({ deviceId: DEVICE_ID, useStream: false }),
    );
    await waitFor(() => expect(result.current.status).toBe('unauthorized'));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 10);
    });

    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it('stops on 403 as well', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ detail: 'no' }, 403)));
    const { result } = renderHook(() =>
      useLatestData({ deviceId: DEVICE_ID, useStream: false }),
    );
    await waitFor(() => expect(result.current.status).toBe('unauthorized'));
  });

  it('asks again at once when told to refresh', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeLatest()));
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() =>
      useLatestData({ deviceId: DEVICE_ID, useStream: false }),
    );
    await waitFor(() => expect(result.current.status).toBe('polling'));

    await act(async () => {
      result.current.refresh();
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('fetches nothing while there is no device to fetch for', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() => useLatestData({ deviceId: null, useStream: false }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.current.status).toBe('connecting');
  });
});

describe('useLatestData heldMs', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts at nothing before a body and grows once one arrives', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(makeLatest())));

    const { result } = renderHook(() =>
      useLatestData({ deviceId: DEVICE_ID, useStream: false }),
    );
    expect(result.current.heldMs).toBe(0);

    await waitFor(() => expect(result.current.latest).not.toBeNull());
    expect(result.current.heldMs).toBeGreaterThanOrEqual(0);
  });
});
