import { describe, expect, it, vi } from 'vitest';
import example from '../../config.example.json';
import { assertBuildable } from './buildRules';
import { ConfigError, loadRuntimeConfig, parseRuntimeConfig } from './runtimeConfig';

const CONFIG = {
  userPoolId: 'test-pool',
  userPoolClientId: 'test-client',
  tankId: '7',
  deviceId: 'frdm-test-0007',
};

function answering(body: string, status = 200): () => Promise<Response> {
  return async () => new Response(body, { status });
}

describe('loadRuntimeConfig', () => {
  it('reads the file, and never from the cache', async () => {
    const send = vi.fn(answering(JSON.stringify({ ...CONFIG, tankId: ' 7 ', other: 1 })));
    await expect(loadRuntimeConfig(send)).resolves.toEqual(CONFIG);
    expect(send).toHaveBeenCalledWith('/config.json', { cache: 'no-store' });
  });

  it.each([
    ['a start page sent instead of the file', '<!doctype html><html></html>', 200],
    ['a missing file', 'not found', 404],
    ['a file that the storage hides', 'denied', 403],
    ['an empty file', '', 200],
  ])('counts %s as not set up', async (_case, body, status) => {
    await expect(loadRuntimeConfig(answering(body, status))).rejects.toBeInstanceOf(ConfigError);
  });

  it('does not call a server that fails, or no network, a wrong setup', async () => {
    const failing = loadRuntimeConfig(answering('', 502));
    await expect(failing).rejects.toThrow('502');
    await expect(failing).rejects.not.toBeInstanceOf(ConfigError);

    const offline = loadRuntimeConfig(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(offline).rejects.toBeInstanceOf(TypeError);
  });
});

describe('parseRuntimeConfig', () => {
  it.each(Object.keys(CONFIG))('names %s when it is missing, empty or not text', (field) => {
    for (const value of [undefined, ' ', 7, null]) {
      expect(() => parseRuntimeConfig({ ...CONFIG, [field]: value })).toThrow(field);
    }
  });

  it.each([null, [], 'text', 7])('refuses %j', (content) => {
    expect(() => parseRuntimeConfig(content)).toThrow(ConfigError);
  });

  it('refuses the example as it is, which names the same fields', () => {
    expect(Object.keys(example)).toEqual(Object.keys(CONFIG));
    expect(() => parseRuntimeConfig(example)).toThrow(ConfigError);
  });
});

describe('assertBuildable', () => {
  it.each([{}, { VITE_API_MODE: 'mock' }, { VITE_API_MODE: 'login', VITE_API_TOKEN: '' }])(
    'lets %j be built',
    (env) => {
      expect(() => assertBuildable(env)).not.toThrow();
    },
  );

  it.each([{ VITE_API_MODE: 'http' }, { VITE_API_MODE: 'login', VITE_API_TOKEN: 'local-test-token' }])(
    'refuses a build with %j, without showing the token',
    (env) => {
      expect(() => assertBuildable(env)).toThrow(/development server only/);
      expect(() => assertBuildable(env)).not.toThrow(/local-test-token/);
    },
  );
});
