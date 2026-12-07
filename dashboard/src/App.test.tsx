import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';

function renderAt(route: string): void {
  render(
    <MemoryRouter initialEntries={[route]}>
      <App />
    </MemoryRouter>,
  );
}

describe('App', () => {
  it('opens on the overview, inside the dashboard shell', () => {
    renderAt('/');

    expect(screen.getByText('Tank-AI')).toBeInTheDocument();
    expect(screen.getByText('Industrial Intelligence')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Overview' })).toBeInTheDocument();
  });

  // A destination the sidebar offers has to lead somewhere that says what it
  // is, rather than to a blank screen or to invented figures.
  it('says plainly when a destination is not built yet', () => {
    renderAt('/reports');

    expect(screen.getByRole('heading', { name: 'Reports' })).toBeInTheDocument();
    expect(screen.getByText(/not part of Phase 1/)).toBeInTheDocument();
  });

  it('sends an unknown route back to the overview', () => {
    renderAt('/nowhere');
    expect(screen.getByRole('heading', { name: 'Overview' })).toBeInTheDocument();
  });
});
