import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEVICE_ID,
  TANK_ID,
  jsonResponse,
  makeAlarmHistory,
  makeLatest,
} from '../../test/fixtures';
import {
  ApiError,
  backendUrl,
  fetchAlarms,
  fetchLatest,
  isUnauthorized,
  latestStreamUrl,
} from '../tankapiclient';

// Some tests here change the configured URL, so each one starts from the same
// value rather than from whatever the one before it left behind.
beforeEach(() => {
  vi.stubEnv('VITE_BACKEND_URL', 'http://backend.test');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('backendUrl', () => {
  it('reads the configured URL', () => {
    expect(backendUrl()).toBe('http://backend.test');
  });

  it('drops a trailing slash so paths do not double up', () => {
    vi.stubEnv('VITE_BACKEND_URL', 'http://backend.test/');
    expect(backendUrl()).toBe('http://backend.test');
  });

  it('refuses to guess when it is not configured', () => {
    vi.stubEnv('VITE_BACKEND_URL', '');
    expect(() => backendUrl()).toThrow('VITE_BACKEND_URL');
  });
});

describe('fetchLatest', () => {
  it('asks the latest-values route of the device', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeLatest()));
    vi.stubGlobal('fetch', fetchSpy);

    const latest = await fetchLatest(DEVICE_ID);

    expect(fetchSpy.mock.calls[0][0]).toBe(
      `http://backend.test/v1/devices/${DEVICE_ID}/latest`,
    );
    expect(latest.device_id).toBe(DEVICE_ID);
  });

  it('escapes a device id so it cannot change the path', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeLatest()));
    vi.stubGlobal('fetch', fetchSpy);

    await fetchLatest('a/../b');

    expect(fetchSpy.mock.calls[0][0]).toBe('http://backend.test/v1/devices/a%2F..%2Fb/latest');
  });

  it('sends no Authorization header when there is no token', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeLatest()));
    vi.stubGlobal('fetch', fetchSpy);

    await fetchLatest(DEVICE_ID);

    const headers = (fetchSpy.mock.calls[0][1] as RequestInit).headers as Record<
      string,
      string
    >;
    expect(headers.Authorization).toBeUndefined();
  });

  it('raises an ApiError carrying the status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ detail: 'no' }, 404)));

    await expect(fetchLatest(DEVICE_ID)).rejects.toBeInstanceOf(ApiError);
    await expect(fetchLatest(DEVICE_ID)).rejects.toMatchObject({ status: 404 });
  });
});

describe('fetchAlarms', () => {
  it('asks the tank alarms route with the window', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeAlarmHistory()));
    vi.stubGlobal('fetch', fetchSpy);

    await fetchAlarms(TANK_ID, { from: 100, to: 200 });

    expect(fetchSpy.mock.calls[0][0]).toBe(
      `http://backend.test/v1/tanks/${TANK_ID}/alarms?from=100&to=200`,
    );
  });

  it('passes a limit when given one', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(makeAlarmHistory()));
    vi.stubGlobal('fetch', fetchSpy);

    await fetchAlarms(TANK_ID, { from: 100, to: 200, limit: 50 });

    expect(fetchSpy.mock.calls[0][0]).toContain('limit=50');
  });
});

describe('isUnauthorized', () => {
  it('recognises the two statuses that mean signing in again', () => {
    expect(isUnauthorized(new ApiError(401, 'no'))).toBe(true);
    expect(isUnauthorized(new ApiError(403, 'no'))).toBe(true);
  });

  it('does not treat another failure as a session problem', () => {
    expect(isUnauthorized(new ApiError(500, 'no'))).toBe(false);
    expect(isUnauthorized(new TypeError('network down'))).toBe(false);
  });
});

describe('latestStreamUrl', () => {
  it('points at the stream beside the latest-values route', () => {
    expect(latestStreamUrl(DEVICE_ID)).toBe(
      `http://backend.test/v1/devices/${DEVICE_ID}/latest/stream`,
    );
  });
});
