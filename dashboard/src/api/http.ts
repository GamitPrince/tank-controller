// The real client: TankApiClient over the backend's read-only /v1 routes.
//
// ADR-0008: the browser calls the FastAPI backend with the Cognito access token
// as a bearer token, and never talks to the MQTT broker. Phase 1 is read-only,
// so this client issues GET and nothing else; the backend's write routes
// (acknowledging an alarm, thresholds, level settings, claims) are not called
// from here, and nothing here can reach a device.

import {
  adaptAlarms,
  adaptLatest,
  adaptTrend,
  type AlarmHistoryWire,
  type LatestWire,
  type ReadingMinuteWire,
  type ReadingMinutesWire,
} from './adapt';
import { ApiError, HTTP_UNAUTHORIZED, kindForStatus } from './errors';
import type { TokenSource } from './tokens';
import type { AlarmsResponse, LatestResponse, TankApiClient } from './types';
import type { TimeRange, TrendPoint } from '@/types/index';

/** The real client; the same shape as the mock since S-138. */
export type HttpClient = TankApiClient;

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface HttpClientOptions {
  /** Prefix for every request; empty means the page's own origin (the dev proxy). */
  baseUrl: string;
  /** Gives the access token sent as `Authorization: Bearer`. */
  tokens: TokenSource;
  fetch?: FetchLike;
  /** Returns the current time in Unix ms; injected so a test can fix the clock. */
  now?: () => number;
}

const MS_PER_S = 1_000;
const MS_PER_HOUR = 3_600_000;
/** The alarm history the screens show: the last day. */
export const ALARM_WINDOW_S = 86_400;
/** The backend's own ceiling on rows per per-minute call (S-118). */
const MINUTES_LIMIT = 1_440;
/**
 * The most per-minute pages fetched for one trend. The backend's row limit
 * covers every signal, about an hour a page, so 6H takes six or seven.
 */
export const MAX_TREND_PAGES = 10;
/**
 * The ranges the per-minute endpoint can serve today. 24H and 7D would take
 * dozens to hundreds of calls until it can filter by signal (S-137 [Confirm] 6).
 */
const TREND_SPAN_MS: Partial<Record<TimeRange, number>> = {
  '1H': MS_PER_HOUR,
  '6H': 6 * MS_PER_HOUR,
};

type Query = Record<string, string>;

export function createHttpClient(options: HttpClientOptions): HttpClient {
  const send: FetchLike = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const now = options.now ?? ((): number => Date.now());

  const { tokens } = options;
  let renewal: { refused: string; result: Promise<string | null> } | null = null;

  /** One renewal for each refused token, however many requests it was refused for. */
  function renewOnce(refused: string): Promise<string | null> {
    if (renewal?.refused !== refused) {
      const result = tokens.renew(refused);
      renewal = { refused, result };
      // One that failed, for example offline, may be tried again.
      result.catch(() => {
        if (renewal?.result === result) renewal = null;
      });
    }
    return renewal.result;
  }

  async function get(url: string, token: string): Promise<Response> {
    try {
      return await send(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        cache: 'no-store',
      });
    } catch {
      throw new ApiError('network');
    }
  }

  /** Sends the request, and after a 401 once more with a renewed token. */
  async function getSignedIn(url: string): Promise<Response> {
    const token = await tokens.current();
    const response = await get(url, token);
    if (response.status !== HTTP_UNAUTHORIZED) return response;

    const renewed = await renewOnce(token);
    if (renewed === null) {
      tokens.ended(token);
      return response;
    }
    const second = await get(url, renewed);
    if (second.status === HTTP_UNAUTHORIZED) tokens.ended(renewed);
    return second;
  }

  async function getJson<T>(path: string, query: Query = {}): Promise<T> {
    const search = new URLSearchParams(query).toString();
    const url = `${options.baseUrl}${path}${search ? `?${search}` : ''}`;
    const response = await getSignedIn(url);
    if (!response.ok) throw new ApiError(kindForStatus(response.status), response.status);
    try {
      return (await response.json()) as T;
    } catch {
      throw new ApiError('bad-response', response.status);
    }
  }

  async function minutesPages(
    tankId: string,
    startMs: number,
    endMs: number,
  ): Promise<ReadingMinuteWire[]> {
    const rows: ReadingMinuteWire[] = [];
    let end = endMs;
    for (let page = 0; page < MAX_TREND_PAGES; page += 1) {
      const answer = await getJson<ReadingMinutesWire>(
        `/v1/tanks/${encodeURIComponent(tankId)}/readings/minutes`,
        {
          start_time: new Date(startMs).toISOString(),
          end_time: new Date(end).toISOString(),
          limit: String(MINUTES_LIMIT),
        },
      );
      if (!Array.isArray(answer?.minutes)) throw new ApiError('bad-response');
      if (!answer.more) return [...rows, ...answer.minutes];

      // The limit may cut the oldest minute part-way through its signals, so
      // drop that minute here and ask for it again whole on the next page.
      const oldest = Math.min(...answer.minutes.map((row) => Date.parse(row.minute)));
      if (!(oldest < end)) throw new ApiError('bad-response');
      rows.push(...answer.minutes.filter((row) => Date.parse(row.minute) !== oldest));
      end = oldest + 1;
    }
    // Showing part of the range as if it were the whole would mislead.
    throw new ApiError('not-supported');
  }

  return {
    async getLatest(deviceId: string): Promise<LatestResponse> {
      const wire = await getJson<LatestWire>(`/v1/devices/${encodeURIComponent(deviceId)}/latest`);
      return adaptLatest(wire);
    },

    async getAlarms(tankId: string): Promise<AlarmsResponse> {
      const to = Math.floor(now() / MS_PER_S) + 1;
      const wire = await getJson<AlarmHistoryWire>(`/v1/tanks/${encodeURIComponent(tankId)}/alarms`, {
        from: String(to - ALARM_WINDOW_S),
        to: String(to),
      });
      return adaptAlarms(wire);
    },

    async getTrend(tankId: string, range: TimeRange): Promise<TrendPoint[]> {
      const span = TREND_SPAN_MS[range];
      if (span === undefined) throw new ApiError('not-supported');
      const endMs = now();
      const startMs = endMs - span;
      return adaptTrend(await minutesPages(tankId, startMs, endMs), startMs, endMs);
    },
  };
}
