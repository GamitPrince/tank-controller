import { describe, expect, it } from 'vitest';
import {
  configFromEnv,
  createClient,
  HTTP_POLL_INTERVAL_MS,
  MOCK_POLL_INTERVAL_MS,
} from './client';
import { plants as fixturePlants } from './fixtures';
import { mockClient } from './mock';
import { ConfigError, type RuntimeConfig } from './runtimeConfig';
import { signedOut } from './tokens';

const HTTP_ENV = {
  VITE_API_MODE: 'http',
  VITE_API_TOKEN: 'local-test-token',
  VITE_TANK_ID: '12',
  VITE_DEVICE_ID: 'frdm-pilot-0001',
};

const RUNTIME: RuntimeConfig = {
  userPoolId: 'test-pool',
  userPoolClientId: 'test-client',
  tankId: '7',
  deviceId: 'frdm-test-0007',
};

describe('configFromEnv', () => {
  it('uses the mock and the fixtures when nothing is set', () => {
    const config = configFromEnv({});
    expect(config.mode).toBe('mock');
    expect(config.tokens).toBe(signedOut);
    expect(config.session).toBeNull();
    expect(config.plants).toBe(fixturePlants);
    expect(config.pollIntervalMs).toBe(MOCK_POLL_INTERVAL_MS);
    expect(createClient(config)).toBe(mockClient);
  });

  it('builds http mode around the one configured tank', async () => {
    const config = configFromEnv({ ...HTTP_ENV, VITE_API_BASE_URL: ' http://127.0.0.1:8000 ' });
    expect(config).toMatchObject({
      mode: 'http',
      baseUrl: 'http://127.0.0.1:8000',
      pollIntervalMs: HTTP_POLL_INTERVAL_MS,
    });
    await expect(config.tokens.current()).resolves.toBe('local-test-token');
    expect(config.plants).toHaveLength(1);
    expect(config.plants[0].tanks).toEqual([
      { id: '12', name: 'Tank 12', deviceId: 'frdm-pilot-0001' },
    ]);
    expect(createClient(config)).not.toBe(mockClient);
  });

  it('reads the poll interval', () => {
    expect(configFromEnv({ ...HTTP_ENV, VITE_POLL_INTERVAL_MS: '2500' }).pollIntervalMs).toBe(2500);
  });

  it.each(['0', '-5', '1.5', 'often'])('refuses the poll interval %s', (interval) => {
    expect(() => configFromEnv({ ...HTTP_ENV, VITE_POLL_INTERVAL_MS: interval })).toThrow(
      ConfigError,
    );
  });

  it.each(['VITE_API_TOKEN', 'VITE_TANK_ID', 'VITE_DEVICE_ID'])(
    'stops rather than fall back to fixtures when %s is missing',
    (name) => {
      expect(() => configFromEnv({ ...HTTP_ENV, [name]: ' ' })).toThrow(name);
    },
  );

  it('takes the tank of login mode from /config.json, and starts with nobody signed in', async () => {
    const config = configFromEnv({ VITE_API_MODE: 'login' }, RUNTIME);
    expect(config).toMatchObject({ mode: 'login', baseUrl: '', pollIntervalMs: HTTP_POLL_INTERVAL_MS });
    expect(config.plants.map((plant) => plant.tanks)).toEqual([
      [{ id: '7', name: 'Tank 7', deviceId: 'frdm-test-0007' }],
    ]);
    expect(config.tokens).toBe(config.session?.tokens);
    expect(config.session?.state()).toMatchObject({ step: 'sign-in' });
    await expect(config.tokens.current()).rejects.toMatchObject({ kind: 'unauthenticated' });
    expect(createClient(config)).not.toBe(mockClient);
  });

  it('stops login mode without /config.json, or with a fixed token', () => {
    expect(() => configFromEnv({ VITE_API_MODE: 'login' })).toThrow('/config.json');
    expect(() =>
      configFromEnv({ VITE_API_MODE: 'login', VITE_API_TOKEN: 'local-test-token' }, RUNTIME),
    ).toThrow('VITE_API_TOKEN');
  });

  it('refuses an unknown mode', () => {
    expect(() => configFromEnv({ VITE_API_MODE: 'live' })).toThrow(ConfigError);
  });
});
