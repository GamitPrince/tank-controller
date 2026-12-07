import { render, type RenderResult } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@/theme/ThemeContext';
import type { ThemeName } from '@/theme/colors';
import { buildLatest } from '@/api/fixtures';
import type { LatestResponse, SignalReading } from '@/api/types';

interface RenderOptions {
  /** Where the router starts. */
  route?: string;
  theme?: ThemeName;
}

/** Renders inside the providers every screen needs: a router and a theme. */
export function renderWithProviders(
  ui: React.ReactNode,
  { route = '/', theme = 'night' }: RenderOptions = {},
): RenderResult {
  return render(
    <ThemeProvider initialTheme={theme}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </ThemeProvider>,
  );
}

/** A fixed moment, so a test never depends on the wall clock. */
export const FIXED_NOW = Date.UTC(2026, 11, 5, 10, 30, 0);

export function latestFixture(overrides: Record<number, Partial<SignalReading>> = {}): LatestResponse {
  const latest = buildLatest('frdm-test-0001', FIXED_NOW);

  for (const [id, patch] of Object.entries(overrides)) {
    const signalId = Number(id);
    latest.signals[signalId] = { ...latest.signals[signalId], ...patch };
  }

  return latest;
}
