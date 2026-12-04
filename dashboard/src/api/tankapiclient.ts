/**
 * The read-only client for the backend.
 *
 * Phase 1 is read-only monitoring (AGENTS.md section 1) and the dashboard never
 * sends a command to a device, so this client issues GET requests only. The one
 * write the screens can reach is the alarm acknowledgement, which is a cloud
 * record for people and never reaches a device (ADR-0008, S-093); it is not
 * part of S-125 and is not here.
 *
 * No URL is hardcoded: `VITE_BACKEND_URL` says where the backend answers
 * (S-125 criterion 8).
 */

import type { AlarmHistory, Latest } from './types';

/** The backend's origin, without a trailing slash. */
export function backendUrl(): string {
  const configured = import.meta.env.VITE_BACKEND_URL;
  if (configured === undefined || configured === '') {
    throw new Error(
      'VITE_BACKEND_URL is not set; the dashboard does not guess the backend URL.',
    );
  }
  return configured.replace(/\/+$/, '');
}

/** Raised when the backend answers with a status outside 2xx. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** Whether the status means the caller must sign in again (S-124). */
export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

export interface RequestOptions {
  /** The Cognito access token, when the session has one (S-075, S-124). */
  token?: string;
  signal?: AbortSignal;
}

function headers(token: string | undefined): HeadersInit {
  const base: Record<string, string> = { Accept: 'application/json' };
  if (token !== undefined && token !== '') {
    base.Authorization = `Bearer ${token}`;
  }
  return base;
}

async function getJson<T>(path: string, options: RequestOptions): Promise<T> {
  const response = await fetch(`${backendUrl()}${path}`, {
    method: 'GET',
    // The operator must never read a cached reading as a current one, so the
    // polling path asks for a fresh answer every time.
    cache: 'no-store',
    headers: headers(options.token),
    signal: options.signal,
  });
  if (!response.ok) {
    throw new ApiError(response.status, `GET ${path} answered ${response.status}`);
  }
  return (await response.json()) as T;
}

/** `GET /v1/devices/{device_id}/latest`: each signal's newest value (S-084, S-086). */
export function fetchLatest(deviceId: string, options: RequestOptions = {}): Promise<Latest> {
  return getJson<Latest>(`/v1/devices/${encodeURIComponent(deviceId)}/latest`, options);
}

export interface AlarmQuery extends RequestOptions {
  /** Unix seconds, included. */
  from: number;
  /** Unix seconds, excluded. */
  to: number;
  limit?: number;
}

/** `GET /v1/tanks/{tank_id}/alarms`: the tank's alarm events, newest first (S-091, S-094). */
export function fetchAlarms(tankId: number, query: AlarmQuery): Promise<AlarmHistory> {
  const search = new URLSearchParams({ from: String(query.from), to: String(query.to) });
  if (query.limit !== undefined) {
    search.set('limit', String(query.limit));
  }
  return getJson<AlarmHistory>(`/v1/tanks/${tankId}/alarms?${search.toString()}`, query);
}

/** The path a live stream of latest values would be served at. */
export function latestStreamUrl(deviceId: string): string {
  return `${backendUrl()}/v1/devices/${encodeURIComponent(deviceId)}/latest/stream`;
}
