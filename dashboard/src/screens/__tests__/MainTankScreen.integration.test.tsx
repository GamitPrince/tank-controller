/**
 * The screen over time: the stream, the fallback, and what the operator sees
 * while the feed is down.
 *
 * The test that matters most is "turns the whole screen stale during a
 * dropout". It is the one that would catch the failure this story exists to
 * prevent: a tablet left on a shelf showing hour-old readings in green.
 */

import { render, screen, waitFor } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEVICE_ID,
  TANK_ID,
  jsonResponse,
  makeAlarmHistory,
  makeLatest,
} from '../../test/fixtures';
import type { Latest } from '../../api/types';
import { POLL_INTERVAL_MS } from '../../hooks/useLatestData';
import { STALE_ALLOWANCE_S } from '../../signals/freshness';
import { MainTankScreen } from '../MainTankScreen';

/** A stand-in for `EventSource` the test can drive. */
class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly url: string;
  closed = false;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  close() {
    this.closed = true;
  }

  send(body: unknown) {
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(body) }));
  }

  fail() {
    this.onerror?.(new Event('error'));
  }

  static get last(): FakeEventSource {
    const found = FakeEventSource.instances.at(-1);
    if (found === undefined) {
      throw new Error('no EventSource was opened');
    }
    return found;
  }
}

function renderScreen(useStream: boolean) {
  return render(
    <MainTankScreen
      tankId={TANK_ID}
      tankName="Bitumen tank 2"
      deviceId={DEVICE_ID}
      breadcrumbs={['Astec', 'Nashik plant', 'Bitumen tank 2']}
      useStream={useStream}
    />,
  );
}

/** Answers alarms always, and latest values only while `latest` is not null. */
function stubBackend(latest: () => Latest | null) {
  const fetchSpy = vi.fn((url: string) => {
    if (url.includes('/alarms')) {
      return Promise.resolve(jsonResponse(makeAlarmHistory()));
    }
    const body = latest();
    if (body === null) {
      return Promise.reject(new TypeError('network down'));
    }
    return Promise.resolve(jsonResponse(body));
  });
  vi.stubGlobal('fetch', fetchSpy);
  return fetchSpy;
}

describe('MainTankScreen over a live connection', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows the stream as the source once a body arrives on it', async () => {
    stubBackend(() => makeLatest());
    renderScreen(true);

    await act(async () => {
      FakeEventSource.last.send(makeLatest());
    });

    expect(screen.getByTestId('connection-status')).toHaveTextContent('Live stream');
    expect(screen.getByTestId('tile-temp_product_upper_a')).toHaveTextContent('85.5');
  });

  it('falls back to polling when the stream fails, and keeps showing data', async () => {
    stubBackend(() => makeLatest());
    renderScreen(true);

    await act(async () => {
      FakeEventSource.last.fail();
      await vi.advanceTimersByTimeAsync(0);
    });

    await waitFor(() =>
      expect(screen.getByTestId('connection-status')).toHaveTextContent('Polling'),
    );
    expect(screen.getByTestId('tile-temp_product_upper_a')).toHaveTextContent('85.5');
  });
});

describe('MainTankScreen during a dropout', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('turns the whole screen stale during a dropout, without a new body', async () => {
    // One good body, then the backend goes away. Nothing new arrives, so the
    // only thing that can change the screen is the passing of time.
    let online = true;
    stubBackend(() => (online ? makeLatest() : null));

    renderScreen(false);
    await waitFor(() =>
      expect(screen.getByTestId('tile-temp_product_upper_a')).toHaveTextContent('Live'),
    );

    online = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync((STALE_ALLOWANCE_S + 2) * 1000);
    });

    const tile = screen.getByTestId('tile-temp_product_upper_a');
    expect(tile).toHaveTextContent('Not current');
    expect(tile).not.toHaveTextContent('Live');
    expect(tile.dataset.current).toBe('false');
    // The figure is still there, labelled, rather than blanked out.
    expect(tile).toHaveTextContent('85.5');
  });

  it('turns every tile stale, not just the one being watched', async () => {
    let online = true;
    stubBackend(() => (online ? makeLatest() : null));

    renderScreen(false);
    await waitFor(() => expect(screen.queryByTestId('no-data')).toBeNull());

    online = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync((STALE_ALLOWANCE_S + 2) * 1000);
    });

    const tiles = screen.getAllByTestId(/^tile-/);
    expect(tiles.length).toBeGreaterThan(20);
    for (const tile of tiles) {
      expect(tile.dataset.current, `${tile.dataset.testid} is still current`).not.toBe('true');
    }
  });

  it('stops drawing the level fill once the reading behind it is stale', async () => {
    let online = true;
    stubBackend(() => (online ? makeLatest() : null));

    renderScreen(false);
    await waitFor(() => expect(screen.getByTestId('level-fill')).toBeInTheDocument());

    online = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync((STALE_ALLOWANCE_S + 2) * 1000);
    });

    expect(screen.queryByTestId('level-fill')).toBeNull();
    expect(screen.getByTestId('tank-graphic')).toHaveTextContent('not current');
  });

  it('says the device data is not current in the header too', async () => {
    let online = true;
    stubBackend(() => (online ? makeLatest() : null));

    renderScreen(false);
    await waitFor(() =>
      expect(screen.getByTestId('device-liveness')).toHaveTextContent('Live'),
    );

    online = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync((STALE_ALLOWANCE_S + 2) * 1000);
    });

    expect(screen.getByTestId('device-liveness')).toHaveTextContent('Not current');
    expect(screen.getByTestId('connection-status')).toHaveTextContent('Reconnecting');
  });

  it('shows the age climbing while the feed is down', async () => {
    let online = true;
    stubBackend(() => (online ? makeLatest() : null));

    renderScreen(false);
    await waitFor(() =>
      expect(screen.getByTestId('tile-temp_product_upper_a')).toHaveTextContent('1 s ago'),
    );

    online = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40_000);
    });

    expect(screen.getByTestId('tile-temp_product_upper_a')).toHaveTextContent('41 s ago');
  });

  it('comes back to live once the backend answers again', async () => {
    let online = true;
    stubBackend(() => (online ? makeLatest(shiftedToNow()) : null));

    renderScreen(false);
    await waitFor(() => expect(screen.queryByTestId('no-data')).toBeNull());

    online = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync((STALE_ALLOWANCE_S + 2) * 1000);
    });
    expect(screen.getByTestId('tile-temp_product_upper_a')).toHaveTextContent('Not current');

    online = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 8);
    });

    await waitFor(() =>
      expect(screen.getByTestId('tile-temp_product_upper_a')).toHaveTextContent('Live'),
    );
    expect(screen.getByTestId('connection-status')).toHaveTextContent('Polling');
  });

  it('never claims a device whose clock is not set is live', async () => {
    stubBackend(() => {
      const latest = makeLatest({ device: 'time-unknown' });
      return {
        ...latest,
        values: latest.values.map((value) => ({ ...value, liveness: 'time-unknown' as const })),
      };
    });

    renderScreen(false);
    await waitFor(() =>
      expect(screen.getByTestId('tile-temp_product_upper_a')).toHaveTextContent(
        'Time not known',
      ),
    );
    expect(screen.getByTestId('device-liveness')).toHaveTextContent('Time not known');
    expect(screen.getByTestId('tile-temp_product_upper_a')).not.toHaveTextContent('Live');
  });
});

/**
 * A body stamped at the clock the test is running on, so a reading fetched
 * after the timers have been wound forward is genuinely fresh.
 */
function shiftedToNow(): Partial<Latest> {
  const t = Math.floor(Date.now() / 1000);
  const base = makeLatest();
  return {
    server_time: t,
    last_t: t,
    values: base.values.map((value) => ({ ...value, t })),
    level: { ...base.level, t },
  };
}
