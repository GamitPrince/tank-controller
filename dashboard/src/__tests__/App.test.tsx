import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { jsonResponse, makeAlarmHistory, makeLatest } from '../test/fixtures';
import { App } from '../App';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('App routing', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          jsonResponse(url.includes('/alarms') ? makeAlarmHistory() : makeLatest()),
        ),
      ),
    );
    vi.stubGlobal('EventSource', undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens the main screen for a tank and device', async () => {
    renderAt('/tank/7?device=frdm-0001&name=Bitumen%20tank%202&customer=Astec&plant=Nashik');

    await waitFor(() => expect(screen.getByTestId('tank-header')).toBeInTheDocument());
    expect(screen.getByTestId('tank-header')).toHaveTextContent('Bitumen tank 2');
    expect(screen.getByTestId('tank-header')).toHaveTextContent('Astec › Nashik');
  });

  it('falls back to a plain tank name when none is given', async () => {
    renderAt('/tank/7?device=frdm-0001');
    await waitFor(() => expect(screen.getByTestId('tank-header')).toHaveTextContent('Tank 7'));
  });

  it('asks for a device rather than guessing one', () => {
    renderAt('/tank/7');
    expect(screen.getByRole('heading')).toHaveTextContent('Tank not specified');
  });

  it('refuses a tank id that is not a positive whole number', () => {
    renderAt('/tank/nonsense?device=frdm-0001');
    expect(screen.getByRole('heading')).toHaveTextContent('Tank not specified');
  });

  it('refuses tank zero', () => {
    renderAt('/tank/0?device=frdm-0001');
    expect(screen.getByRole('heading')).toHaveTextContent('Tank not specified');
  });

  it('sends an unknown path to a tank screen', () => {
    renderAt('/somewhere-else');
    // No device in the query, so the screen asks for one rather than guessing.
    expect(screen.getByRole('heading')).toHaveTextContent('Tank not specified');
  });
});
