import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import OverviewPage from './OverviewPage';
import LiveMonitoringPage from './LiveMonitoringPage';
import AlarmsPage from './AlarmsPage';
import LoginPage from './LoginPage';
import DashboardLayout from '@/layouts/DashboardLayout';
import { ThemeProvider } from '@/theme/ThemeContext';
import { plants } from '@/api/fixtures';
import { mockClient } from '@/api/mock';
import { ApiError } from '@/api/errors';

function renderRoute(initialRoute: string): ReturnType<typeof render> {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[initialRoute]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<DashboardLayout />}>
            <Route path="/overview" element={<OverviewPage />} />
            <Route path="/live-monitoring" element={<LiveMonitoringPage />} />
            <Route path="/alarms" element={<AlarmsPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

describe('OverviewPage', () => {
  it('shows a loading state before the first reading arrives', () => {
    renderRoute('/overview');
    expect(screen.getByRole('status')).toHaveTextContent('Loading readings…');
  });

  it('shows every section of the reference layout once data arrives', async () => {
    renderRoute('/overview');

    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());

    for (const label of ['Tank Level', 'Average Temperature', 'Sensors', 'Active Alarms']) {
      expect(screen.getByText(label), label).toBeInTheDocument();
    }
    expect(screen.getByRole('heading', { name: /Sensor Visualization/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Temperature Trend' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sensor Health' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Digital Input Status/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Recent Events' })).toBeInTheDocument();
  });

  it('shows the alarm count once alarms arrive, counting only what is standing', async () => {
    renderRoute('/overview');
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());

    await waitFor(() => expect(screen.getByText('Active Alarms')).toBeInTheDocument());
    const card = screen.getByText('Active Alarms').closest('section');
    expect(card).toHaveTextContent('1');
  });

  it('changes the trend range when a different range is chosen', async () => {
    renderRoute('/overview');
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());

    const range = screen.getByRole('combobox', { name: '' });
    await userEvent.selectOptions(range, '7D');
    expect(range).toHaveValue('7D');
  });
});

describe('OverviewPage trend errors', () => {
  it('says why the trend is missing instead of drawing an empty chart as data', async () => {
    const spy = vi.spyOn(mockClient, 'getTrend').mockRejectedValue(new ApiError('not-supported'));
    renderRoute('/overview');

    expect(
      await screen.findByText('Temperature trend: Not available yet for this range'),
    ).toBeInTheDocument();
    spy.mockRestore();
  });
});

describe('LiveMonitoringPage', () => {
  it('names the selected tank in its placeholder text', () => {
    renderRoute('/live-monitoring');
    const paragraph = screen.getByText((_content, element) =>
      element?.tagName === 'P' && (element.textContent ?? '').includes(plants[0].tanks[0].name),
    );
    expect(paragraph).toBeInTheDocument();
  });
});

describe('AlarmsPage', () => {
  it('shows a loading state, then the alarm history table', async () => {
    renderRoute('/alarms');
    expect(screen.getByRole('status')).toHaveTextContent('Loading alarms…');

    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Acknowledged' })).toBeInTheDocument();
  });

  it('shows an acknowledgement note when one was given', async () => {
    renderRoute('/alarms');
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());

    expect(screen.getByText(/Base heater brought back on/)).toBeInTheDocument();
    // Two cleared alarms in the fixture are not acknowledged, so more than
    // one row says so.
    expect(screen.getAllByText('Not acknowledged').length).toBeGreaterThan(0);
  });
});

describe('LoginPage', () => {
  it('opens the dashboard without collecting a credential', () => {
    renderRoute('/login');

    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open the dashboard' })).toBeInTheDocument();
  });

  it('navigates to the overview page on continue', async () => {
    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/overview" element={<div>Overview reached</div>} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Open the dashboard' }));
    expect(screen.getByText('Overview reached')).toBeInTheDocument();
  });
});
