/**
 * The live feed of one device's latest values.
 *
 * ADR-0008 decision: live updates by server-sent events with a polling
 * fallback, and the browser never talks to the broker. So this hook tries a
 * stream first and polls when it cannot have one:
 *
 *   - It opens an `EventSource` on the latest-values stream. Each message is a
 *     `Latest` body, the same shape the plain endpoint returns.
 *   - If the stream cannot be opened, errors, or sends nothing within
 *     `streamTimeoutMs`, it is dropped and the hook polls `GET
 *     /v1/devices/{device_id}/latest` every `pollIntervalMs`.
 *   - A failed attempt backs off (`backoffMs`) up to 30 s, and the hook says so
 *     rather than leaving the last body looking current.
 *
 * The backend has no stream route yet: `/v1/devices/{device_id}/latest` is a
 * plain JSON endpoint, so in practice this hook polls today and will use the
 * stream as soon as one is served, with no change here. Adding that route is
 * backend work and is not part of S-125. [Confirm]
 *
 * What the hook deliberately does not do is decide whether a value is current.
 * It reports when the body arrived (`heldMs`), and `src/signals/freshness.ts`
 * judges every value against that, so a dropout makes the screen go stale on
 * its own instead of freezing on a reading that still claims to be live.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ApiError, fetchLatest, latestStreamUrl } from '../api/tankapiclient';
import type { Latest } from '../api/types';
import { MAX_BACKOFF_MS, backoffMs } from './backoff';
import { monotonicNow, useNow } from './useNow';

/** How often the fallback asks for a fresh body. */
export const POLL_INTERVAL_MS = 5000;

/** How long a stream may stay silent after opening before it is given up on. */
export const STREAM_TIMEOUT_MS = 3000;

/** How the screen is being fed, which the header shows the operator. */
export type ConnectionStatus =
  /** No body yet, and the first attempt is still out. */
  | 'connecting'
  /** A stream is open and sending. */
  | 'streaming'
  /** The stream was given up on; the fallback is asking every few seconds. */
  | 'polling'
  /** An attempt failed; another is scheduled. A body may still be on screen. */
  | 'reconnecting'
  /** The caller must sign in again; retrying would not help. */
  | 'unauthorized';

export interface UseLatestDataOptions {
  /** The device whose values to show. Nothing is fetched while this is null. */
  deviceId: string | null;
  /** The Cognito access token, when the session has one (S-124). */
  token?: string;
  pollIntervalMs?: number;
  streamTimeoutMs?: number;
  maxBackoffMs?: number;
  /** Set false to poll only; the tests use it to exercise the fallback. */
  useStream?: boolean;
}

export interface UseLatestDataResult {
  /** The newest body received, or null before the first one arrives. */
  latest: Latest | null;
  /** How long the browser has held `latest`, by a monotonic clock. */
  heldMs: number;
  status: ConnectionStatus;
  /** Why the last attempt failed, for the header to show. */
  error: string | null;
  /** Consecutive failed attempts; zero once one succeeds. */
  failures: number;
  /** Ask again now, without waiting for the schedule. */
  refresh: () => void;
}

interface Received {
  latest: Latest;
  /** The monotonic clock when this body arrived. */
  at: number;
}

export function useLatestData(options: UseLatestDataOptions): UseLatestDataResult {
  const {
    deviceId,
    token,
    pollIntervalMs = POLL_INTERVAL_MS,
    streamTimeoutMs = STREAM_TIMEOUT_MS,
    maxBackoffMs = MAX_BACKOFF_MS,
    useStream = true,
  } = options;

  const [received, setReceived] = useState<Received | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [failures, setFailures] = useState(0);
  // Bumped by refresh() to restart the effect, which tears the transport down
  // and starts again from a stream attempt.
  const [attemptKey, setAttemptKey] = useState(0);

  const now = useNow();

  const refresh = useCallback(() => setAttemptKey((key) => key + 1), []);

  // Read inside the effect so a token change does not restart the transport
  // mid-poll; the next request picks the new one up.
  const tokenRef = useRef(token);
  tokenRef.current = token;

  useEffect(() => {
    if (deviceId === null) {
      setStatus('connecting');
      return;
    }

    let stopped = false;
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const controller = new AbortController();
    let consecutiveFailures = 0;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const closeStream = () => {
      if (source !== null) {
        source.close();
        source = null;
      }
    };

    const accept = (latest: Latest) => {
      if (stopped) {
        return;
      }
      consecutiveFailures = 0;
      setReceived({ latest, at: monotonicNow() });
      setFailures(0);
      setError(null);
    };

    const fail = (reason: unknown): number => {
      consecutiveFailures += 1;
      setFailures(consecutiveFailures);
      setError(reason instanceof Error ? reason.message : String(reason));
      return backoffMs(consecutiveFailures, pollIntervalMs, maxBackoffMs);
    };

    const poll = async () => {
      if (stopped) {
        return;
      }
      try {
        const latest = await fetchLatest(deviceId, {
          token: tokenRef.current,
          signal: controller.signal,
        });
        accept(latest);
        if (stopped) {
          return;
        }
        setStatus('polling');
        timer = setTimeout(poll, pollIntervalMs);
      } catch (reason) {
        if (stopped || controller.signal.aborted) {
          return;
        }
        if (reason instanceof ApiError && (reason.status === 401 || reason.status === 403)) {
          // Retrying with the same token would fail the same way; the shell
          // signs the operator in again (S-124).
          setStatus('unauthorized');
          setError(reason.message);
          return;
        }
        const wait = fail(reason);
        setStatus('reconnecting');
        timer = setTimeout(poll, wait);
      }
    };

    const fallBackToPolling = () => {
      closeStream();
      clearTimer();
      if (!stopped) {
        void poll();
      }
    };

    const openStream = () => {
      source = new EventSource(latestStreamUrl(deviceId), { withCredentials: true });
      // A stream that opens but says nothing is no better than none, so it is
      // given a deadline to produce its first body.
      timer = setTimeout(fallBackToPolling, streamTimeoutMs);
      source.onmessage = (event: MessageEvent<string>) => {
        clearTimer();
        try {
          accept(JSON.parse(event.data) as Latest);
          setStatus('streaming');
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : String(reason));
          fallBackToPolling();
        }
      };
      source.onerror = fallBackToPolling;
    };

    // EventSource carries no Authorization header, so a stream is only
    // attempted where the browser has it and the caller has not asked to poll.
    if (useStream && typeof EventSource !== 'undefined') {
      openStream();
    } else {
      void poll();
    }

    return () => {
      stopped = true;
      clearTimer();
      closeStream();
      controller.abort();
    };
  }, [deviceId, attemptKey, pollIntervalMs, streamTimeoutMs, maxBackoffMs, useStream]);

  const heldMs = useMemo(() => {
    if (received === null) {
      return 0;
    }
    // `now` ticks once a second so this recomputes and the ages on screen move.
    return Math.max(0, Math.max(now, monotonicNow()) - received.at);
  }, [received, now]);

  return {
    latest: received?.latest ?? null,
    heldMs,
    status,
    error,
    failures,
    refresh,
  };
}
