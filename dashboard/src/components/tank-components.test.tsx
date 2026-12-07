import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import StatusBadge from './StatusBadge';
import TankPanel from './TankPanel';
import { ThemeProvider } from '@/theme/ThemeContext';
import * as mockApi from '@/api/mock';

// Mock the hooks
vi.mock('@/hooks/useSensorData', () => ({
  useSensorData: vi.fn(),
}));

vi.mock('@/hooks/useAlarms', () => ({
  useAlarms: vi.fn(),
}));

vi.mock('@/signals/summary', () => ({
  temperatureSummary: (latest: any) => ({
    average: 45.5,
    min: 40,
    max: 50,
  }),
}));

vi.mock('@/format', () => ({
  getTimeAgo: (ms: number) => '30 s ago',
}));

const renderWithTheme = (component: React.ReactNode) => {
  return render(<ThemeProvider>{component}</ThemeProvider>);
};

describe('StatusBadge', () => {
  it('renders dash when count is null', () => {
    renderWithTheme(<StatusBadge count={null} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('renders zero alarms badge in green', () => {
    const { container } = renderWithTheme(<StatusBadge count={0} />);
    const badge = container.querySelector('.bg-success');
    expect(badge).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
  });

  it('renders 1-3 alarms badge in orange', () => {
    const { container } = renderWithTheme(<StatusBadge count={2} />);
    const badge = container.querySelector('.bg-warning');
    expect(badge).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('renders >3 alarms badge in red', () => {
    const { container } = renderWithTheme(<StatusBadge count={5} />);
    const badge = container.querySelector('.bg-error');
    expect(badge).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
  });
});

describe('TankPanel', () => {
  const mockTank = {
    id: 'tank-1',
    name: 'Tank A',
    deviceId: 'device-1',
  };

  const mockLatestData: any = {
    device_id: 'device-1',
    timestamp_unix_ms: Date.now(),
    signals: {
      1: { value: 50, quality: 'good' as const, age_ms: 100, liveness: 'live' as const, unit: '%' },
      2: { value: 25, quality: 'good' as const, age_ms: 100, liveness: 'live' as const, unit: '°C' },
      3: { value: 30, quality: 'good' as const, age_ms: 100, liveness: 'live' as const, unit: '°C' },
      4: { value: 35, quality: 'good' as const, age_ms: 100, liveness: 'live' as const, unit: '°C' },
      5: { value: 40, quality: 'good' as const, age_ms: 100, liveness: 'live' as const, unit: '°C' },
      6: { value: 45, quality: 'good' as const, age_ms: 100, liveness: 'live' as const, unit: '°C' },
      7: { value: 50, quality: 'good' as const, age_ms: 100, liveness: 'live' as const, unit: '°C' },
      8: { value: 55, quality: 'good' as const, age_ms: 100, liveness: 'live' as const, unit: '°C' },
    },
    level: { level_pct: 50, volume_litres: 5000 },
  };

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('renders tank name', async () => {
    const { useSensorData } = await import('@/hooks/useSensorData');
    const { useAlarms } = await import('@/hooks/useAlarms');

    vi.mocked(useSensorData).mockReturnValue({
      loading: false,
      error: null,
      data: mockLatestData,
      lastUpdate: Date.now(),
    });

    vi.mocked(useAlarms).mockReturnValue({
      alarms: [],
    } as any);

    renderWithTheme(<TankPanel tank={mockTank} />);
    expect(screen.getByText('Tank A')).toBeInTheDocument();
  });

  it('renders loading state', async () => {
    const { useSensorData } = await import('@/hooks/useSensorData');
    const { useAlarms } = await import('@/hooks/useAlarms');

    vi.mocked(useSensorData).mockReturnValue({
      loading: true,
      error: null,
      data: null,
      lastUpdate: Date.now(),
    });

    vi.mocked(useAlarms).mockReturnValue({
      alarms: [],
    } as any);

    renderWithTheme(<TankPanel tank={mockTank} />);
    expect(screen.getByText('Loading...')).toBeInTheDocument();
  });

  it('renders error state', async () => {
    const { useSensorData } = await import('@/hooks/useSensorData');
    const { useAlarms } = await import('@/hooks/useAlarms');

    vi.mocked(useSensorData).mockReturnValue({
      loading: false,
      error: 'Network error',
      data: null,
      lastUpdate: Date.now(),
    });

    vi.mocked(useAlarms).mockReturnValue({
      alarms: [],
    } as any);

    renderWithTheme(<TankPanel tank={mockTank} />);
    expect(screen.getByText('Network error')).toBeInTheDocument();
  });

  it('displays level percentage', async () => {
    const { useSensorData } = await import('@/hooks/useSensorData');
    const { useAlarms } = await import('@/hooks/useAlarms');

    vi.mocked(useSensorData).mockReturnValue({
      loading: false,
      error: null,
      data: mockLatestData,
      lastUpdate: Date.now(),
    });

    vi.mocked(useAlarms).mockReturnValue({
      alarms: [],
    } as any);

    renderWithTheme(<TankPanel tank={mockTank} />);
    expect(screen.getByText('50%')).toBeInTheDocument();
  });

  it('displays temperature', async () => {
    const { useSensorData } = await import('@/hooks/useSensorData');
    const { useAlarms } = await import('@/hooks/useAlarms');

    vi.mocked(useSensorData).mockReturnValue({
      loading: false,
      error: null,
      data: mockLatestData,
      lastUpdate: Date.now(),
    });

    vi.mocked(useAlarms).mockReturnValue({
      alarms: [],
    } as any);

    renderWithTheme(<TankPanel tank={mockTank} />);
    expect(screen.getByText(/45\.5°C/)).toBeInTheDocument();
  });

  it('displays alarm count', async () => {
    const { useSensorData } = await import('@/hooks/useSensorData');
    const { useAlarms } = await import('@/hooks/useAlarms');

    vi.mocked(useSensorData).mockReturnValue({
      loading: false,
      error: null,
      data: mockLatestData,
      lastUpdate: Date.now(),
    });

    vi.mocked(useAlarms).mockReturnValue({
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
    } as any);

    renderWithTheme(<TankPanel tank={mockTank} />);
    expect(screen.getByText('1')).toBeInTheDocument();
  });

  it('shows stale border when data is not live', async () => {
    const { useSensorData } = await import('@/hooks/useSensorData');
    const { useAlarms } = await import('@/hooks/useAlarms');

    const staleData: any = {
      ...mockLatestData,
      signals: {
        ...mockLatestData.signals,
        1: { ...mockLatestData.signals[1], liveness: 'stale' as const },
      },
    };

    vi.mocked(useSensorData).mockReturnValue({
      loading: false,
      error: null,
      data: staleData,
      lastUpdate: Date.now(),
    });

    vi.mocked(useAlarms).mockReturnValue({
      alarms: [],
    } as any);

    const { container } = renderWithTheme(<TankPanel tank={mockTank} />);
    const staleBorder = container.querySelector('.border-dashed');
    expect(staleBorder).toBeInTheDocument();
    expect(screen.getByText('Unavailable')).toBeInTheDocument();
  });

  it('displays timestamp', async () => {
    const { useSensorData } = await import('@/hooks/useSensorData');
    const { useAlarms } = await import('@/hooks/useAlarms');

    vi.mocked(useSensorData).mockReturnValue({
      loading: false,
      error: null,
      data: mockLatestData,
      lastUpdate: Date.now(),
    });

    vi.mocked(useAlarms).mockReturnValue({
      alarms: [],
    } as any);

    renderWithTheme(<TankPanel tank={mockTank} />);
    expect(screen.getByText('30 s ago')).toBeInTheDocument();
  });
});
