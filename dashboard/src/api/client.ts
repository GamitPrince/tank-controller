// Which client the dashboard uses, and what it shows, from the Vite settings.
// The hooks and the layout read apiClient and apiConfig from S-138 on.
//
// VITE_API_MODE=mock (the default) keeps the fixtures and makes no network
// call. VITE_API_MODE=http talks to the backend and needs a token, a tank and
// its device; a missing one stops the app with a clear message rather than
// falling back to fixtures, which would show invented data as plant data.
//
// LOCAL USE ONLY: a VITE_ variable is compiled into the bundle, so a token set
// here is readable by anyone who has the built files. Put it in
// dashboard/.env.local (ignored by Git) on a developer's machine and never
// build a deployable bundle with it. Signing in through Cognito replaces this
// in a later story (S-137 [Confirm] 1).

import { plants as fixturePlants } from './fixtures';
import { createHttpClient } from './http';
import { mockClient } from './mock';
import type { TankApiClient } from './types';
import type { Plant } from '@/types/index';

export type ApiMode = 'mock' | 'http';

export interface ApiConfig {
  mode: ApiMode;
  baseUrl: string;
  token: string;
  /** The plants and tanks the header offers. */
  plants: readonly Plant[];
  /** How often the newest values are fetched. */
  pollIntervalMs: number;
}

export type EnvLike = Partial<Record<string, string | undefined>>;

/** The mock answers at once, so it can be polled fast enough to see movement. */
export const MOCK_POLL_INTERVAL_MS = 200;
/** The backend is polled no faster than a scan batch arrives (5 s). */
export const HTTP_POLL_INTERVAL_MS = 5_000;
const CONFIGURED_PLANT_ID = 'configured';

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

function required(env: EnvLike, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new ConfigError(`VITE_API_MODE=http needs ${name}; see dashboard/.env.example`);
  return value;
}

function pollInterval(env: EnvLike): number {
  const text = env.VITE_POLL_INTERVAL_MS?.trim();
  if (!text) return HTTP_POLL_INTERVAL_MS;
  const value = Number(text);
  if (!Number.isInteger(value) || value <= 0) {
    throw new ConfigError('VITE_POLL_INTERVAL_MS must be a positive whole number of milliseconds');
  }
  return value;
}

export function configFromEnv(env: EnvLike): ApiConfig {
  const mode = env.VITE_API_MODE?.trim() || 'mock';
  if (mode === 'mock') {
    return { mode, baseUrl: '', token: '', plants: fixturePlants, pollIntervalMs: MOCK_POLL_INTERVAL_MS };
  }
  if (mode !== 'http') throw new ConfigError(`VITE_API_MODE must be mock or http, not "${mode}"`);

  const token = required(env, 'VITE_API_TOKEN');
  const tankId = required(env, 'VITE_TANK_ID');
  const deviceId = required(env, 'VITE_DEVICE_ID');
  // The backend has no list of the caller's plants and tanks yet (S-137
  // [Confirm] 2), so http mode shows the one tank it was configured with.
  const plant: Plant = {
    id: CONFIGURED_PLANT_ID,
    name: 'Configured plant',
    tanks: [{ id: tankId, name: `Tank ${tankId}`, deviceId }],
  };
  return {
    mode,
    baseUrl: env.VITE_API_BASE_URL?.trim() ?? '',
    token,
    plants: [plant],
    pollIntervalMs: pollInterval(env),
  };
}

export function createClient(config: ApiConfig): TankApiClient {
  if (config.mode === 'mock') return mockClient;
  return createHttpClient({ baseUrl: config.baseUrl, token: config.token });
}

export const apiConfig = configFromEnv(import.meta.env);
export const apiClient = createClient(apiConfig);
