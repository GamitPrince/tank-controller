/**
 * The screen with a body in hand: every signal bound, and nothing that could
 * act on the plant.
 */

import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEVICE_ID,
  TANK_ID,
  jsonResponse,
  makeAlarmEvent,
  makeAlarmHistory,
  makeLatest,
  withQuality,
} from '../../test/fixtures';
import type { Latest } from '../../api/types';
import { SIGNALS } from '../../signals/catalog';
import { MainTankScreen } from '../MainTankScreen';

/** Answers the latest-values route and the alarms route from one pair of bodies. */
function stubBackend(latest: Latest, events = makeAlarmHistory()) {
  // Typed so the recorded calls carry the request options as well as the URL.
  const fetchSpy = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>((url) => {
    if (url.includes('/latest')) {
      return Promise.resolve(jsonResponse(latest));
    }
    if (url.includes('/alarms')) {
      return Promise.resolve(jsonResponse(events));
    }
    return Promise.reject(new Error(`no stub for ${url}`));
  });
  vi.stubGlobal('fetch', fetchSpy);
  return fetchSpy;
}

function renderScreen() {
  return render(
    <MainTankScreen
      tankId={TANK_ID}
      tankName="Bitumen tank 2"
      deviceId={DEVICE_ID}
      breadcrumbs={['Astec', 'Nashik plant', 'Bitumen tank 2']}
      useStream={false}
    />,
  );
}

describe('MainTankScreen', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('says there is no data before the first body arrives', () => {
    stubBackend(makeLatest());
    renderScreen();
    expect(screen.getByTestId('no-data')).toHaveTextContent('No data yet');
  });

  it('renders a tile for every signal of the list once a body arrives', async () => {
    stubBackend(makeLatest());
    renderScreen();

    await waitFor(() => expect(screen.queryByTestId('no-data')).toBeNull());

    for (const signal of SIGNALS) {
      expect(
        screen.getByTestId(`tile-${signal.name}`),
        `${signal.name} has no tile`,
      ).toBeInTheDocument();
    }
  });

  it('renders all 23 Phase 1 plant signals in their groups', async () => {
    stubBackend(makeLatest());
    renderScreen();
    await waitFor(() => expect(screen.getByTestId('group-level')).toBeInTheDocument());

    const countIn = (group: string) =>
      screen.getByTestId(`group-${group}`).querySelectorAll('[data-testid^="tile-"]').length;

    expect(countIn('level')).toBe(2);
    expect(countIn('temperature')).toBe(6);
    expect(countIn('alarm')).toBe(8);
    expect(countIn('equipment')).toBe(7);
    expect(countIn('health')).toBe(4);
  });

  it('shows the scaled readings, not the transmitted integers', async () => {
    stubBackend(makeLatest());
    renderScreen();

    await waitFor(() =>
      expect(screen.getByTestId('tile-level_radar_loop_current')).toHaveTextContent('14.80'),
    );
    expect(screen.getByTestId('tile-temp_product_upper_a')).toHaveTextContent('85.5');
    expect(screen.getByTestId('tile-level_radar_loop_current')).not.toHaveTextContent('14800');
  });

  it('shows the equipment contacts in their own words', async () => {
    stubBackend(makeLatest());
    renderScreen();

    await waitFor(() =>
      expect(screen.getByTestId('tile-status_inlet_pump')).toHaveTextContent('Running'),
    );
    expect(screen.getByTestId('tile-status_outlet_pump')).toHaveTextContent('Stopped');
    expect(screen.getByTestId('tile-status_inlet_valve')).toHaveTextContent('Open');
  });

  it('shows an untripped normally-closed contact as normal', async () => {
    stubBackend(makeLatest());
    renderScreen();
    await waitFor(() =>
      expect(screen.getByTestId('tile-alarm_dry_run')).toHaveTextContent('Normal'),
    );
    expect(screen.getByTestId('tile-level_switch_high_high')).toHaveTextContent('Normal');
  });

  it('marks a tripped contact as raised while leaving the rest alone', async () => {
    stubBackend(withQuality(makeLatest(), 3016, 'good', true));
    renderScreen();

    await waitFor(() =>
      expect(screen.getByTestId('tile-alarm_dry_run')).toHaveTextContent('Alarm'),
    );
    expect(screen.getByTestId('tile-alarm_dry_run').dataset.raised).toBe('true');
    expect(screen.getByTestId('tile-alarm_temp_mixture_low').dataset.raised).toBe('false');
    // A running pump reads true as well, and is not an alarm.
    expect(screen.getByTestId('tile-status_inlet_pump').dataset.raised).toBe('false');
  });

  it('draws the tank with the level the cloud computed', async () => {
    stubBackend(makeLatest());
    renderScreen();

    await waitFor(() => expect(screen.getByTestId('tank-graphic')).toBeInTheDocument());
    expect(screen.getByTestId('level-fill').dataset.percent).toBe('68.0');
  });

  it('flags a failed sensor and prints no figure for it', async () => {
    stubBackend(withQuality(makeLatest(), 2003, 'fault', null));
    renderScreen();

    await waitFor(() =>
      expect(screen.getByTestId('tile-temp_product_middle_a')).toHaveTextContent('Fault'),
    );
    expect(screen.getByTestId('tile-temp_product_middle_a')).not.toHaveTextContent('81.2');
    // Its pair is read independently and is unaffected.
    expect(screen.getByTestId('tile-temp_product_middle_b')).toHaveTextContent('80.8');
  });

  it('flags an out-of-range reading and still shows it', async () => {
    stubBackend(withQuality(makeLatest(), 2001, 'out_of_range', 21_500));
    renderScreen();

    await waitFor(() =>
      expect(screen.getByTestId('tile-temp_product_upper_a')).toHaveTextContent('Out of range'),
    );
    expect(screen.getByTestId('tile-temp_product_upper_a')).toHaveTextContent('215.0');
  });

  it('says a signal the device did not send has no reading', async () => {
    const latest = makeLatest();
    stubBackend({
      ...latest,
      values: latest.values.filter((value) => value.signal_id !== 3027),
    });
    renderScreen();

    await waitFor(() =>
      expect(screen.getByTestId('tile-status_main_heater')).toHaveTextContent('No reading'),
    );
  });

  it('shows the standing alarms it was given', async () => {
    stubBackend(
      makeLatest(),
      makeAlarmHistory([makeAlarmEvent({ id: 21, threshold_id: 31, state: 'high' })]),
    );
    renderScreen();

    await waitFor(() => expect(screen.getByTestId('alarm-21')).toBeInTheDocument());
    expect(screen.getByTestId('alarm-banner')).toHaveTextContent('1 standing alarm');
  });

  describe('read-only', () => {
    it('offers nothing but the refresh button', async () => {
      stubBackend(makeLatest());
      renderScreen();
      await waitFor(() => expect(screen.queryByTestId('no-data')).toBeNull());

      const buttons = screen.getAllByRole('button');
      expect(buttons).toHaveLength(1);
      expect(buttons[0]).toHaveAccessibleName('Refresh now');
    });

    it('has no form, input or control of any kind', async () => {
      stubBackend(makeLatest());
      const { container } = renderScreen();
      await waitFor(() => expect(screen.queryByTestId('no-data')).toBeNull());

      expect(container.querySelectorAll('input, select, textarea, form')).toHaveLength(0);
    });

    it('sends only GET requests', async () => {
      const fetchSpy = stubBackend(makeLatest());
      renderScreen();
      await waitFor(() => expect(fetchSpy).toHaveBeenCalled());

      for (const call of fetchSpy.mock.calls) {
        const init = call[1] as RequestInit;
        expect(init.method).toBe('GET');
      }
    });
  });

  it('tells the operator to sign in again when the session has ended', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ detail: 'no' }, 401)));
    renderScreen();

    await waitFor(() =>
      expect(screen.getByTestId('no-data')).toHaveTextContent('Sign in again'),
    );
  });
});
