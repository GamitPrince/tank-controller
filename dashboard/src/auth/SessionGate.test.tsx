import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { signals } from '@/signals/catalog';
import { EMAIL, FakeCognito, PASSWORD, POOL } from '@/test/fakeCognito';
import { expectNoLeaks } from '@/test/noLeaks';
import { click, type } from '@/test/user';
import type { Session } from './session';
// Loaded before the test watches the storage, which the library tries once on loading.
import './cognito';

// The whole app in login mode, between a simulated Cognito and a simulated backend.

const LEVEL = /61[.,]7/;
const NOW_S = Math.floor(Date.now() / 1000);

let cognito: FakeCognito;
let backend: (url: string) => Promise<Response>;
let asked: { url: string; token: string | null }[];
let session: Session;

function plantData(url: string): Response {
  if (!url.includes('/latest')) return Response.json({ events: [], minutes: [], more: false });
  return Response.json({
    device_id: 'frdm-test-0007',
    server_time: NOW_S,
    last_t: NOW_S,
    values: signals.map(({ id }) => ({
      signal_id: id,
      t: NOW_S,
      quality: 'good',
      age_ms: 0,
      value: 1,
      liveness: 'live',
    })),
    level: { status: 'ok', level_percent: 61.7, volume_l: 308_500 },
  });
}

expectNoLeaks();

beforeEach(() => {
  cognito = new FakeCognito();
  backend = async (url) => plantData(url);
  asked = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    if (!url.startsWith('/v1/')) return cognito.fetch(url, init);
    asked.push({ url, token: new Headers(init.headers).get('Authorization') });
    return backend(url);
  });
  vi.stubEnv('VITE_API_MODE', 'login');
  vi.stubEnv('VITE_POLL_INTERVAL_MS', '20');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** Loads the app as start.tsx does: the settings first. */
async function openApp(route = '/'): Promise<void> {
  vi.resetModules();
  const { setRuntimeConfig } = await import('@/api/runtimeConfig');
  const { userPoolId, clientId: userPoolClientId } = POOL;
  setRuntimeConfig({ userPoolId, userPoolClientId, tankId: '7', deviceId: 'frdm-test-0007' });
  const { default: App } = await import('@/App');
  session = (await import('@/api/client')).apiConfig.session as Session;
  render(
    <MemoryRouter initialEntries={[route]}>
      <App />
    </MemoryRouter>,
  );
}

async function signIn(): Promise<void> {
  await type(screen.getByLabelText('Email'), EMAIL);
  await type(screen.getByLabelText('Password'), PASSWORD);
  await click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(screen.queryByLabelText('Email')).not.toBeInTheDocument());
}

describe('the gate around all pages', () => {
  it.each(['/', '/alarms', '/nowhere'])('asks for no plant data at %s without a login', async (route) => {
    await openApp(route);
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    expect(asked).toEqual([]);
  });

  it('opens the page of the address after signing in, and asks with the new token', async () => {
    await openApp('/alarms');
    await signIn();
    expect(screen.getByRole('heading', { level: 1, name: 'Alarms & Events' })).toBeInTheDocument();
    await waitFor(() => expect(asked.length).toBeGreaterThan(0));
    const token = await session.tokens.current();
    expect(new Set(asked.map((request) => request.token))).toEqual(new Set([`Bearer ${token}`]));
  });

  it('removes every value when the backend refuses the login, and stops asking', async () => {
    await openApp();
    await signIn();
    expect((await screen.findAllByText(LEVEL)).length).toBeGreaterThan(0);

    backend = async () => new Response('', { status: 401 });
    expect(await screen.findByRole('alert')).toHaveTextContent(/did not accept your login.*no plant data/);
    expect(screen.queryByText(LEVEL)).not.toBeInTheDocument();
    const before = asked.length;
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    expect(asked).toHaveLength(before);
  });

  it('shows the next person neither an old value nor a late answer', async () => {
    await openApp();
    await signIn();
    await screen.findAllByText(LEVEL);

    let answerLate = (): void => undefined;
    backend = (url) =>
      new Promise((resolve) => {
        answerLate = (): void => resolve(plantData(url));
      });
    const before = asked.length;
    await waitFor(() => expect(asked.length).toBeGreaterThan(before));
    const late = answerLate;
    act(() => session.signOut());
    expect(screen.queryByText(LEVEL)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue('');

    await signIn();
    await act(async () => late());
    expect(screen.getByText('Loading readings…')).toBeInTheDocument();
    expect(screen.queryByText(LEVEL)).not.toBeInTheDocument();
  });
});
