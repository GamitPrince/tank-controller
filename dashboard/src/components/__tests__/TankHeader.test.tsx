import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { ConnectionStatus } from '../../hooks/useLatestData';
import { TOUCH_TARGET_PX } from '../../theme/colors';
import { TankHeader } from '../TankHeader';

function renderHeader(overrides: Partial<Parameters<typeof TankHeader>[0]> = {}) {
  const onRefresh = vi.fn();
  const result = render(
    <TankHeader
      tankName="Bitumen tank 2"
      breadcrumbs={['Astec', 'Nashik plant', 'Bitumen tank 2']}
      deviceId="frdm-0001"
      status="streaming"
      deviceLiveness="live"
      deviceAgeMs={1200}
      failures={0}
      error={null}
      onRefresh={onRefresh}
      {...overrides}
    />,
  );
  return { ...result, onRefresh };
}

describe('TankHeader', () => {
  it('names the tank, the device and where it sits', () => {
    renderHeader();
    const header = screen.getByTestId('tank-header');
    expect(header).toHaveTextContent('Bitumen tank 2');
    expect(header).toHaveTextContent('frdm-0001');
    expect(header).toHaveTextContent('Astec › Nashik plant › Bitumen tank 2');
  });

  it('names each connection state in words', () => {
    const expected: Record<ConnectionStatus, string> = {
      connecting: 'Connecting',
      streaming: 'Live stream',
      polling: 'Polling',
      reconnecting: 'Reconnecting',
      unauthorized: 'Sign in again',
    };
    for (const [status, text] of Object.entries(expected) as [ConnectionStatus, string][]) {
      const { unmount } = renderHeader({ status });
      expect(screen.getByTestId('connection-status')).toHaveTextContent(text);
      unmount();
    }
  });

  it('counts the failed attempts while reconnecting', () => {
    renderHeader({ status: 'reconnecting', failures: 3 });
    expect(screen.getByTestId('connection-status')).toHaveTextContent('3 failed');
  });

  it('shows the device liveness apart from the connection', () => {
    // A stream can be open while the device has stopped sending, so the two are
    // never shown as one thing.
    renderHeader({ status: 'streaming', deviceLiveness: 'stale', deviceAgeMs: 45_000 });
    expect(screen.getByTestId('connection-status')).toHaveTextContent('Live stream');
    expect(screen.getByTestId('device-liveness')).toHaveTextContent('Not current');
    expect(screen.getByTestId('device-liveness')).toHaveTextContent('45 s ago');
  });

  it('says it is waiting before the first reading', () => {
    renderHeader({ deviceLiveness: null, deviceAgeMs: null });
    expect(screen.getByTestId('device-liveness')).toHaveTextContent(
      'Waiting for the first reading',
    );
  });

  it('shows the device as time-unknown when its clock is not set', () => {
    renderHeader({ deviceLiveness: 'time-unknown', deviceAgeMs: null });
    expect(screen.getByTestId('device-liveness')).toHaveTextContent('Time not known');
  });

  it('shows the last error', () => {
    renderHeader({ status: 'reconnecting', error: 'network down' });
    expect(screen.getByTestId('feed-error')).toHaveTextContent('network down');
  });

  it('asks the feed again when the refresh button is pressed', async () => {
    const user = userEvent.setup();
    const { onRefresh } = renderHeader();
    await user.click(screen.getByRole('button', { name: 'Refresh now' }));
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it('offers no control other than refresh, because the screen is read-only', () => {
    renderHeader();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('gives the refresh button a glove-friendly target', () => {
    renderHeader();
    const button = screen.getByRole('button', { name: 'Refresh now' });
    expect(Number.parseInt(button.style.minHeight, 10)).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    expect(Number.parseInt(button.style.minWidth, 10)).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  });
});
