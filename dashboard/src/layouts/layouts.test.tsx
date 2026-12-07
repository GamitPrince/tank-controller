import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, type RenderResult } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Sidebar from './Sidebar';
import DashboardHeader from './DashboardHeader';
import DashboardLayout, { useDashboardContext } from './DashboardLayout';
import { navSections } from './navigation';
import { plants } from '@/api/fixtures';
import { ThemeProvider } from '@/theme/ThemeContext';

function render_(ui: React.ReactNode, route = '/'): RenderResult {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </ThemeProvider>,
  );
}

describe('Sidebar', () => {
  it('lists every destination in both sections', () => {
    render_(<Sidebar raisedAlarmCount={0} />);

    for (const section of navSections) {
      for (const item of section.items) {
        expect(screen.getByRole('link', { name: item.label })).toHaveAttribute(
          'href',
          item.path,
        );
      }
    }
    expect(screen.getByRole('heading', { name: 'Administration' })).toBeInTheDocument();
  });

  it('marks the current page to assistive technology', () => {
    render_(<Sidebar raisedAlarmCount={0} />, '/alarms');

    expect(screen.getByRole('link', { name: /Alarms & Events/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current');
  });

  // The dot is the glance-level repeat of the count, so it only appears when
  // there is something standing, and it carries the count in words.
  it('shows the alarm mark only while an alarm is standing', () => {
    const { unmount } = render_(<Sidebar raisedAlarmCount={0} />);
    expect(screen.queryByRole('img', { name: /standing/ })).not.toBeInTheDocument();
    unmount();

    render_(<Sidebar raisedAlarmCount={3} />);
    expect(screen.getByRole('img', { name: '3 standing' })).toBeInTheDocument();
  });

  it('closes the drawer when a destination is tapped', async () => {
    const onNavigate = vi.fn();
    render_(<Sidebar raisedAlarmCount={0} onNavigate={onNavigate} />);

    await userEvent.click(screen.getByRole('link', { name: 'Reports' }));
    expect(onNavigate).toHaveBeenCalled();
  });
});

describe('DashboardHeader', () => {
  const plant = plants[0];
  const tank = plant.tanks[0];

  const baseProps = {
    title: 'Overview',
    subtitle: 'Real-time tank monitoring and system status',
    plant,
    tank,
    onPlantChange: vi.fn(),
    onTankChange: vi.fn(),
    lastUpdatedUnixMs: 1_700_000_000_000,
    isConnected: true,
    onRefresh: vi.fn(),
    onOpenNav: vi.fn(),
  };

  it('shows the heading, the subtitle and the current selection', () => {
    render_(<DashboardHeader {...baseProps} />);

    expect(screen.getByRole('heading', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByText(baseProps.subtitle)).toBeInTheDocument();
    expect(screen.getByLabelText('Plant')).toHaveValue(plant.id);
    expect(screen.getByLabelText('Tank')).toHaveValue(tank.id);
  });

  it('asks for a plant change when a different plant is chosen', async () => {
    const onPlantChange = vi.fn();
    render_(<DashboardHeader {...baseProps} onPlantChange={onPlantChange} />);

    await userEvent.selectOptions(screen.getByLabelText('Plant'), plants[1].id);
    expect(onPlantChange).toHaveBeenCalledWith(plants[1].id);
  });

  // Colour is never the only carrier, so the connection shows as a word.
  it('words the connection rather than relying on the dot', () => {
    const { unmount } = render_(<DashboardHeader {...baseProps} />);
    expect(screen.getByText('Live (Connected)')).toBeInTheDocument();
    unmount();

    render_(<DashboardHeader {...baseProps} isConnected={false} />);
    expect(screen.getByText('No connection')).toBeInTheDocument();
  });

  it('shows a dash rather than a time before the first reading lands', () => {
    render_(<DashboardHeader {...baseProps} lastUpdatedUnixMs={null} />);
    expect(screen.getByText(/Last updated: —/)).toBeInTheDocument();
  });

  it('refreshes when the refresh control is used', async () => {
    const onRefresh = vi.fn();
    render_(<DashboardHeader {...baseProps} onRefresh={onRefresh} />);

    await userEvent.click(screen.getByRole('button', { name: 'Refresh now' }));
    expect(onRefresh).toHaveBeenCalled();
  });

  it('opens the navigation drawer on a narrow screen', async () => {
    const onOpenNav = vi.fn();
    render_(<DashboardHeader {...baseProps} onOpenNav={onOpenNav} />);

    await userEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    expect(onOpenNav).toHaveBeenCalled();
  });
});

describe('DashboardLayout', () => {
  function Probe(): JSX.Element {
    const { plant, tank } = useDashboardContext();
    return <div>{`${plant.name} / ${tank.name}`}</div>;
  }

  // The layout polls, so every test waits for the first response to settle
  // before it touches anything. Interacting mid-poll is what made these
  // flaky, and it is also what produced the act() warnings.
  async function renderLayout(): Promise<RenderResult> {
    const result = render_(
      <Routes>
        <Route element={<DashboardLayout />}>
          <Route path="/" element={<Probe />} />
        </Route>
      </Routes>,
    );
    // Waiting on the badge, not on the clock: the clock is formatted for the
    // runner's locale, so its first character differs between machines.
    await screen.findByText('Live (Connected)');
    return result;
  }

  it('gives the page the first plant and its first tank', async () => {
    await renderLayout();
    const { name: plantName } = plants[0];
    const { name: tankName } = plants[0].tanks[0];
    expect(screen.getByText(`${plantName} / ${tankName}`)).toBeInTheDocument();
  });

  // Switching plant has to switch tank too: a tank from the old plant is not
  // necessarily on the new one.
  it("falls back to the new plant's first tank when the plant changes", async () => {
    await renderLayout();

    await userEvent.selectOptions(screen.getByLabelText('Plant'), plants[1].id);

    const { name: plantName } = plants[1];
    const { name: tankName } = plants[1].tanks[0];
    expect(screen.getByText(`${plantName} / ${tankName}`)).toBeInTheDocument();
  });

  it('lets the tank be changed within a plant', async () => {
    await renderLayout();

    const secondTank = plants[0].tanks[1];
    await userEvent.selectOptions(screen.getByLabelText('Tank'), secondTank.id);

    expect(screen.getByText(`${plants[0].name} / ${secondTank.name}`)).toBeInTheDocument();
  });

  // Below the sidebar's breakpoint the nav is a drawer, so it has to be
  // reachable and dismissable without a pointer that can hover.
  it('opens the navigation drawer and closes it again', async () => {
    await renderLayout();

    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    // The drawer adds a second copy of the nav, over the page.
    expect(screen.getAllByRole('navigation', { name: 'Main' })).toHaveLength(2);

    fireEvent.click(screen.getAllByRole('button', { name: 'Close navigation' })[0]);
    expect(screen.getAllByRole('navigation', { name: 'Main' })).toHaveLength(1);
  });

  // fireEvent rather than userEvent: userEvent waits on its own timers, and
  // the layout's poll keeps restarting that wait until the test times out.
  it('closes the drawer once a destination is chosen', async () => {
    await renderLayout();

    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    expect(screen.getAllByRole('navigation', { name: 'Main' })).toHaveLength(2);

    fireEvent.click(screen.getAllByRole('link', { name: 'Overview' })[1]);
    expect(screen.getAllByRole('navigation', { name: 'Main' })).toHaveLength(1);
  });

  it('takes its heading from the route being shown', () => {
    render_(
      <Routes>
        <Route element={<DashboardLayout />}>
          <Route path="/reports" element={<Probe />} />
        </Route>
      </Routes>,
      '/reports',
    );

    expect(screen.getByRole('heading', { name: 'Reports' })).toBeInTheDocument();
  });
});
