import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  configFromEnv,
  createClient,
  HTTP_POLL_INTERVAL_MS,
  MOCK_POLL_INTERVAL_MS,
} from './client';
import { plants as fixturePlants } from './fixtures';
import { mockClient } from './mock';

const HTTP_ENV = {
  VITE_API_MODE: 'http',
  VITE_API_TOKEN: 'local-test-token',
  VITE_TANK_ID: '12',
  VITE_DEVICE_ID: 'frdm-pilot-0001',
};

describe('configFromEnv', () => {
  it('uses the mock and the fixtures when nothing is set', () => {
    const config = configFromEnv({});
    expect(config.mode).toBe('mock');
    expect(config.plants).toBe(fixturePlants);
    expect(config.pollIntervalMs).toBe(MOCK_POLL_INTERVAL_MS);
    expect(createClient(config)).toBe(mockClient);
  });

  it('builds http mode around the one configured tank', () => {
    const config = configFromEnv({ ...HTTP_ENV, VITE_API_BASE_URL: ' http://127.0.0.1:8000 ' });
    expect(config).toMatchObject({
      mode: 'http',
      baseUrl: 'http://127.0.0.1:8000',
      token: 'local-test-token',
      pollIntervalMs: HTTP_POLL_INTERVAL_MS,
    });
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

  it('refuses an unknown mode', () => {
    expect(() => configFromEnv({ VITE_API_MODE: 'live' })).toThrow(ConfigError);
  });
});
