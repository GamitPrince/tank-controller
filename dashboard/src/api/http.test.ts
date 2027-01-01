import { describe, expect, it, vi, type Mock } from 'vitest';
import {
  ALARM_WINDOW_S,
  createHttpClient,
  MAX_TREND_PAGES,
  type FetchLike,
  type HttpClient,
} from './http';
import { ApiError, kindForStatus, type ApiErrorKind } from './errors';
import { fixedToken, signedOut, type TokenSource } from './tokens';
import { SignalId } from '@/signals/catalog';
import type { TrendPoint } from '@/types/index';
import type { ReadingMinuteWire } from './adapt';

const NOW = Date.parse('2026-12-08T10:00:30Z');
const TOKEN = 'local-test-token';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

type FakeFetch = ReturnType<typeof vi.fn>;

function fakeFetch(): FakeFetch {
  return vi.fn();
}

function clientWith(fetch: FakeFetch, tokens: TokenSource = fixedToken(TOKEN)): HttpClient {
  return createHttpClient({
    baseUrl: 'http://api.test',
    tokens,
    fetch: fetch as unknown as FetchLike,
    now: () => NOW,
  });
}

function queryOf(url: string): URLSearchParams {
  return new URL(url).searchParams;
}

async function kindOf(run: () => Promise<unknown>): Promise<ApiErrorKind> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    return (error as ApiError).kind;
  }
  throw new Error('expected a rejection');
}

const LATEST = {
  device_id: 'frdm/1',
  server_time: NOW / 1000,
  last_t: NOW / 1000,
  values: [],
  level: { status: 'no_reading', level_percent: null, volume_l: null },
};

describe('requests', () => {
  it('reads the latest values with GET, a bearer token and an encoded path', async () => {
    const fetch = fakeFetch().mockResolvedValue(jsonResponse(LATEST));
    const latest = await clientWith(fetch).getLatest('frdm/1');

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('http://api.test/v1/devices/frdm%2F1/latest');
    expect(init.method).toBe('GET');
    expect(init.cache).toBe('no-store');
    expect(init.headers).toEqual({ Authorization: `Bearer ${TOKEN}`, Accept: 'application/json' });
    expect(latest.level.status).toBe('no_reading');
  });

  it('asks for the last day of alarms in Unix seconds', async () => {
    const fetch = fakeFetch().mockResolvedValue(jsonResponse({ events: [], more: false }));
    await clientWith(fetch).getAlarms('12');

    const url = fetch.mock.calls[0][0];
    expect(url.startsWith('http://api.test/v1/tanks/12/alarms?')).toBe(true);
    const to = Math.floor(NOW / 1000) + 1;
    expect(queryOf(url).get('to')).toBe(String(to));
    expect(queryOf(url).get('from')).toBe(String(to - ALARM_WINDOW_S));
  });

  it('uses the global fetch when none is given', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(LATEST));
    await createHttpClient({ baseUrl: '', tokens: fixedToken(TOKEN) }).getLatest('d');
    expect(spy).toHaveBeenCalledWith('/v1/devices/d/latest', expect.anything());
    spy.mockRestore();
  });
});

describe('errors', () => {
  it.each([
    [401, 'unauthenticated'],
    [403, 'forbidden'],
    [404, 'not-found'],
    [422, 'bad-request'],
    [503, 'unavailable'],
    [500, 'server'],
  ])('turns HTTP %s into %s', async (status, kind) => {
    const fetch = fakeFetch().mockResolvedValue(jsonResponse({ detail: 'x' }, status));
    expect(await kindOf(() => clientWith(fetch).getLatest('d'))).toBe(kind);
    expect(kindForStatus(status)).toBe(kind);
  });

  it('keeps the status and a fixed message, not the server detail', async () => {
    const fetch = fakeFetch().mockResolvedValue(jsonResponse({ detail: 'secret' }, 403));
    const error = (await clientWith(fetch)
      .getAlarms('1')
      .catch((e: unknown) => e)) as ApiError;
    expect(error.status).toBe(403);
    expect(error.message).toBe('This account may not see this data');
  });

  it('reports a dropped network as network', async () => {
    const fetch = fakeFetch().mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await kindOf(() => clientWith(fetch).getLatest('d'))).toBe('network');
  });

  it('reports a body that is not JSON as bad-response', async () => {
    const fetch = fakeFetch().mockResolvedValue(new Response('<html>', { status: 200 }));
    expect(await kindOf(() => clientWith(fetch).getLatest('d'))).toBe('bad-response');
  });
});

describe('a token that changes', () => {
  /** A backend that accepts only the tokens given, and the login that hands them out. */
  function backendAccepting(accepted: string[]): FakeFetch {
    return fakeFetch().mockImplementation(async (_url: string, init: RequestInit) => {
      const sent = (init.headers as Record<string, string>).Authorization;
      const ok = accepted.some((token) => sent === `Bearer ${token}`);
      return ok ? jsonResponse(LATEST) : jsonResponse({ detail: 'not authenticated' }, 401);
    });
  }

  type FakeLogin = { [K in keyof TokenSource]: Mock<TokenSource[K]> };

  function login(first: string, next: string | null): FakeLogin {
    return {
      current: vi.fn<TokenSource['current']>().mockResolvedValue(first),
      renew: vi.fn<TokenSource['renew']>().mockResolvedValue(next),
      ended: vi.fn<TokenSource['ended']>(),
    };
  }

  it('asks for the token before every request', async () => {
    const fetch = backendAccepting(['one', 'two']);
    const tokens = login('one', null);
    const client = clientWith(fetch, tokens);

    await client.getLatest('d');
    tokens.current.mockResolvedValue('two');
    await client.getLatest('d');

    const sent = fetch.mock.calls.map(([, init]) => init.headers.Authorization);
    expect(sent).toEqual(['Bearer one', 'Bearer two']);
  });

  it('renews once for three requests refused together, and repeats each once', async () => {
    const fetch = backendAccepting(['new']);
    const tokens = login('old', 'new');
    const client = clientWith(fetch, tokens);

    await Promise.all([client.getLatest('a'), client.getLatest('b'), client.getLatest('c')]);

    expect(tokens.renew).toHaveBeenCalledTimes(1);
    expect(tokens.renew).toHaveBeenCalledWith('old');
    expect(fetch).toHaveBeenCalledTimes(6);
    expect(tokens.ended).not.toHaveBeenCalled();
  });

  it('ends the login when the renewed token is refused too, without a third try', async () => {
    const fetch = backendAccepting([]);
    const tokens = login('old', 'new');

    expect(await kindOf(() => clientWith(fetch, tokens).getLatest('d'))).toBe('unauthenticated');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(tokens.ended).toHaveBeenCalledWith('new');
  });

  it('ends the login when there is no other token', async () => {
    const fetch = backendAccepting([]);
    const tokens = login('old', null);

    expect(await kindOf(() => clientWith(fetch, tokens).getLatest('d'))).toBe('unauthenticated');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(tokens.ended).toHaveBeenCalledWith('old');
  });

  it('keeps the login when renewing fails for want of a network, and tries again later', async () => {
    const tokens = login('old', 'new');
    tokens.renew.mockRejectedValueOnce(new ApiError('network'));
    const client = clientWith(backendAccepting(['new']), tokens);

    expect(await kindOf(() => client.getLatest('d'))).toBe('network');
    expect(tokens.ended).not.toHaveBeenCalled();
    await expect(client.getLatest('d')).resolves.toBeDefined();
    expect(tokens.renew).toHaveBeenCalledTimes(2);
  });

  it.each([403, 404, 500, 503])('neither renews nor ends the login after a %s', async (status) => {
    const fetch = fakeFetch().mockResolvedValue(jsonResponse({ detail: 'x' }, status));
    const tokens = login('old', 'new');

    await kindOf(() => clientWith(fetch, tokens).getLatest('d'));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(tokens.renew).not.toHaveBeenCalled();
    expect(tokens.ended).not.toHaveBeenCalled();
  });

  it('sends nothing while nobody is signed in', async () => {
    const fetch = fakeFetch();
    expect(await kindOf(() => clientWith(fetch, signedOut).getLatest('d'))).toBe('unauthenticated');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('the trend', () => {
  const row = (minute: string, avg: number): ReadingMinuteWire => ({
    minute,
    signal_id: SignalId.TempUpperA,
    good_samples: 60,
    avg_value: avg,
  });

  it('asks for the last hour in ISO times and returns it oldest first', async () => {
    const fetch = fakeFetch()
      .mockResolvedValue(jsonResponse({ minutes: [row('2026-12-08T09:59:00Z', 2500)], more: false }));
    const points = await clientWith(fetch).getTrend('5', '1H');

    const query = queryOf(fetch.mock.calls[0][0]);
    expect(query.get('start_time')).toBe('2026-12-08T09:00:30.000Z');
    expect(query.get('end_time')).toBe('2026-12-08T10:00:30.000Z');
    expect(query.get('limit')).toBe('1440');
    expect(points).toHaveLength(60);
    const last = points.find((p) => p.timestampUnixMs === Date.parse('2026-12-08T09:59:00Z'));
    expect(last?.values['Upper A']).toBe(25);
  });

  it('pages back through more, asking again for the minute the limit cut', async () => {
    const fetch = fakeFetch()
      .mockResolvedValueOnce(
        jsonResponse({
          minutes: [row('2026-12-08T09:59:00Z', 2600), row('2026-12-08T09:30:00Z', 1)],
          more: true,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ minutes: [row('2026-12-08T09:30:00Z', 2400)], more: false }),
      );
    const points = await clientWith(fetch).getTrend('5', '6H');

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(queryOf(fetch.mock.calls[1][0]).get('end_time')).toBe('2026-12-08T09:30:00.001Z');
    const at = (iso: string): TrendPoint | undefined => points.find((p) => p.timestampUnixMs === Date.parse(iso));
    expect(at('2026-12-08T09:30:00Z')?.values['Upper A']).toBe(24);
    expect(at('2026-12-08T09:59:00Z')?.values['Upper A']).toBe(26);
  });

  it('refuses to show part of a range when the pages run out', async () => {
    let minute = Date.parse('2026-12-08T09:59:00Z');
    const fetch = fakeFetch().mockImplementation(async () => {
      minute -= 60_000;
      return jsonResponse({ minutes: [row(new Date(minute).toISOString(), 1)], more: true });
    });
    expect(await kindOf(() => clientWith(fetch).getTrend('5', '6H'))).toBe('not-supported');
    expect(fetch).toHaveBeenCalledTimes(MAX_TREND_PAGES);
  });

  it('refuses a page that does not move back in time', async () => {
    const fetch = fakeFetch()
      .mockResolvedValue(jsonResponse({ minutes: [row('2026-12-08T11:00:00Z', 1)], more: true }));
    expect(await kindOf(() => clientWith(fetch).getTrend('5', '1H'))).toBe('bad-response');
  });

  it('refuses a reply without minutes', async () => {
    const fetch = fakeFetch().mockResolvedValue(jsonResponse({ more: false }));
    expect(await kindOf(() => clientWith(fetch).getTrend('5', '1H'))).toBe('bad-response');
  });

  it.each(['24H', '7D'] as const)('reports %s as not available yet, with no request', async (range) => {
    const fetch = fakeFetch();
    expect(await kindOf(() => clientWith(fetch).getTrend('5', range))).toBe('not-supported');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('read-only', () => {
  it('offers no method but the three reads', () => {
    const client = clientWith(fakeFetch());
    expect(Object.keys(client).sort()).toEqual(['getAlarms', 'getLatest', 'getTrend']);
  });
});
