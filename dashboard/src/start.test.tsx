import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ConfigError, runtimeConfig, setRuntimeConfig } from '@/api/runtimeConfig';
import { start } from './start';

const CONFIG = {
  userPoolId: 'test-pool',
  userPoolClientId: 'test-client',
  tankId: '7',
  deviceId: 'frdm-test-0007',
};

const root = { render: (node: React.ReactNode): void => void render(<>{node}</>) };
const app = { default: (): JSX.Element => <p>The dashboard</p> };

describe('start', () => {
  const fetch = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    setRuntimeConfig(null);
    fetch.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([undefined, 'mock', 'http'])('asks for no settings in mode %s', async (mode) => {
    await start(root, mode, async () => app);
    expect(screen.getByText('The dashboard')).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('has the settings of login mode before it loads the app', async () => {
    fetch.mockResolvedValue(new Response(JSON.stringify(CONFIG)));
    const loadApp = vi.fn(async () => {
      expect(runtimeConfig()).toEqual(CONFIG);
      return app;
    });
    await start(root, 'login', loadApp);
    expect(screen.getByText('The dashboard')).toBeInTheDocument();
  });

  it('says that it is not set up, and loads no app that could show made-up data', async () => {
    fetch.mockResolvedValue(new Response('<!doctype html>'));
    const loadApp = vi.fn(async () => app);
    await start(root, 'login', loadApp);

    expect(screen.getByRole('alert')).toHaveTextContent('The dashboard is not set up');
    expect(screen.getByText(/config\.json/)).toBeInTheDocument();
    expect(loadApp).not.toHaveBeenCalled();
  });

  it('says the same when a setting of the app itself is missing', async () => {
    await start(root, 'http', () => Promise.reject(new ConfigError('needs VITE_TANK_ID')));
    expect(screen.getByRole('alert')).toHaveTextContent('The dashboard is not set up');
    expect(screen.getByText('needs VITE_TANK_ID')).toBeInTheDocument();
  });

  it('asks for a reload when the network is away', async () => {
    fetch.mockRejectedValue(new TypeError('Failed to fetch'));
    await start(root, 'login', async () => app);
    expect(screen.getByRole('alert')).toHaveTextContent('Check the network');
    expect(screen.queryByText('Failed to fetch')).not.toBeInTheDocument();
  });
});
