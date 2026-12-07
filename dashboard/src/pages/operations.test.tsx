import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import OperationsView from './OperationsView';
import SettingsView from './SettingsView';
import { ThemeProvider } from '@/theme/ThemeContext';
import * as mockApi from '@/api/mock';

// Mock the hooks and components
vi.mock('@/layouts/DashboardLayout', () => ({
  useDashboardContext: () => ({
    plant: {
      id: 'plant-1',
      name: 'Plant A',
      tanks: [
        {
          id: 'tank-1',
          name: 'Tank A',
          deviceId: 'device-1',
        },
        {
          id: 'tank-2',
          name: 'Tank B',
          deviceId: 'device-2',
        },
      ],
    },
  }),
}));

vi.mock('@/hooks/useSensorData', () => ({
  useSensorData: vi.fn(() => ({
    loading: false,
    error: null,
    data: {
      device_id: 'device-1',
      timestamp_unix_ms: Date.now(),
      signals: {
        1: { value: 50, quality: 'good', age_ms: 1000, liveness: 'live', unit: '%' },
        2: { value: 25, quality: 'good', age_ms: 1000, liveness: 'live', unit: '°C' },
      },
      level: { level_pct: 50, volume_litres: 5000 },
    },
    lastUpdate: Date.now(),
  })),
}));

vi.mock('@/hooks/useAlarms', () => ({
  useAlarms: vi.fn(() => ({
    alarms: [
      {
        event_id: 1,
        signal_id: 1,
        value: 100,
        state: 'raised',
        timestamp_unix_ms: Date.now(),
        acknowledged: null,
      },
    ],
  })),
}));

const renderWithProviders = (component: React.ReactNode) => {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/operations']}>
        {component}
      </MemoryRouter>
    </ThemeProvider>,
  );
};

describe('OperationsView', () => {
  it('renders operations heading', () => {
    renderWithProviders(<OperationsView />);
    expect(screen.getByText('Operations')).toBeInTheDocument();
  });

  it('renders tank grid with multiple tanks', () => {
    renderWithProviders(<OperationsView />);
    expect(screen.getByText('Tank A')).toBeInTheDocument();
    expect(screen.getByText('Tank B')).toBeInTheDocument();
  });

  it('renders tank panels for each tank', () => {
    renderWithProviders(<OperationsView />);
    const tanks = screen.getAllByRole('article');
    expect(tanks).toHaveLength(2);
  });
});

describe('SettingsView', () => {
  it('renders settings heading', () => {
    renderWithProviders(<SettingsView />);
    expect(screen.getByText('Settings')).toBeInTheDocument();
  });

  it('renders phase 1 notice', () => {
    renderWithProviders(<SettingsView />);
    expect(screen.getByText(/Phase 1: Tank settings are read-only/)).toBeInTheDocument();
  });

  it('renders tank list table', () => {
    renderWithProviders(<SettingsView />);
    expect(screen.getByText('Tank Name')).toBeInTheDocument();
    expect(screen.getByText('Device ID')).toBeInTheDocument();
  });

  it('displays all tanks in settings table', () => {
    renderWithProviders(<SettingsView />);
    expect(screen.getByText('Tank A')).toBeInTheDocument();
    expect(screen.getByText('Tank B')).toBeInTheDocument();
  });

  it('shows device IDs in table', () => {
    renderWithProviders(<SettingsView />);
    expect(screen.getByText('device-1')).toBeInTheDocument();
    expect(screen.getByText('device-2')).toBeInTheDocument();
  });
});
