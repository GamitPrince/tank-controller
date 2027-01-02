// Which client the dashboard uses, and what it shows, from the Vite settings.
// The hooks and the layout read apiClient and apiConfig (S-138).
//
// VITE_API_MODE=mock (the default) keeps the fixtures and makes no network
// call. http talks to the local backend with a fixed token, a tank and its
// device. login talks to the backend as the signed-in user, and takes the tank
// from /config.json (S-204). A missing setting stops the app with a clear
// message rather than falling back to fixtures, which would show invented data
// as plant data.
//
// http is for the development server only: a VITE_ variable is compiled into
// the bundle, where anyone could read the token. Put it in dashboard/.env.local
// (ignored by Git). buildRules.ts refuses a build with one.

import { plants as fixturePlants } from './fixtures';
import { createHttpClient } from './http';
import { mockClient } from './mock';
import { ConfigError, runtimeConfig, type RuntimeConfig } from './runtimeConfig';
import { fixedToken, signedOut, type TokenSource } from './tokens';
import type { TankApiClient } from './types';
import { createCognitoLogin } from '@/auth/cognito';
import { Session } from '@/auth/session';
import type { Plant } from '@/types/index';

export type ApiMode = 'mock' | 'http' | 'login';

export interface ApiConfig {
  mode: ApiMode;
  baseUrl: string;
  tokens: TokenSource;
  /** Who is signed in. Null in the modes without a login. */
  session: Session | null;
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

function required(env: EnvLike, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new ConfigError(`VITE_API_MODE=http needs ${name}; see dashboard/env.example`);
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

/**
 * The backend has no list of the caller's plants and tanks yet (S-137
 * [Confirm] 2), so the header offers the one tank that was configured.
 */
function onePlant(tankId: string, deviceId: string): Plant {
  return {
    id: CONFIGURED_PLANT_ID,
    name: 'Configured plant',
    tanks: [{ id: tankId, name: `Tank ${tankId}`, deviceId }],
  };
}

function loginConfig(
  env: EnvLike,
  runtime: RuntimeConfig | null,
): Pick<ApiConfig, 'session' | 'tokens' | 'plants'> {
  if (env.VITE_API_TOKEN?.trim()) {
    throw new ConfigError('VITE_API_MODE=login takes no VITE_API_TOKEN');
  }
  if (!runtime) throw new ConfigError('VITE_API_MODE=login needs /config.json');
  const { userPoolId, userPoolClientId: clientId, tankId, deviceId } = runtime;
  const session = new Session(() => createCognitoLogin({ userPoolId, clientId }));
  return { session, tokens: session.tokens, plants: [onePlant(tankId, deviceId)] };
}

export function configFromEnv(env: EnvLike, runtime: RuntimeConfig | null = null): ApiConfig {
  const mode = env.VITE_API_MODE?.trim() || 'mock';
  if (mode === 'mock') {
    return {
      mode,
      baseUrl: '',
      tokens: signedOut,
      session: null,
      plants: fixturePlants,
      pollIntervalMs: MOCK_POLL_INTERVAL_MS,
    };
  }
  const shared = {
    baseUrl: env.VITE_API_BASE_URL?.trim() ?? '',
    pollIntervalMs: pollInterval(env),
  };
  if (mode === 'login') {
    return { mode, ...shared, ...loginConfig(env, runtime) };
  }
  if (mode !== 'http') {
    throw new ConfigError(`VITE_API_MODE must be mock, http or login, not "${mode}"`);
  }
  const token = required(env, 'VITE_API_TOKEN');
  const plant = onePlant(required(env, 'VITE_TANK_ID'), required(env, 'VITE_DEVICE_ID'));
  return { mode, ...shared, tokens: fixedToken(token), session: null, plants: [plant] };
}

export function createClient(config: ApiConfig): TankApiClient {
  if (config.mode === 'mock') return mockClient;
  return createHttpClient({ baseUrl: config.baseUrl, tokens: config.tokens });
}

export const apiConfig = configFromEnv(import.meta.env, runtimeConfig());
export const apiClient = createClient(apiConfig);
