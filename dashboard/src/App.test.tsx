import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';

function renderApp(route: string): ReturnType<typeof render> {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <App />
    </MemoryRouter>,
  );
}

describe('App', () => {
  it('sends the root route to the operations page', async () => {
    renderApp('/');
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Operations' })).toBeInTheDocument(),
    );
  });

  it('routes an unknown path to the operations page rather than a blank screen', async () => {
    renderApp('/nothing-here');
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Operations' })).toBeInTheDocument(),
    );
  });

  it('routes to the login page without the dashboard chrome', () => {
    renderApp('/login');
    expect(screen.getByRole('button', { name: 'Open the dashboard' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Operations' })).not.toBeInTheDocument();
  });

  it('routes to settings', async () => {
    renderApp('/settings');
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument(),
    );
  });
});
