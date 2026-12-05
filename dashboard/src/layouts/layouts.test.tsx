import { describe, expect, it } from 'vitest';
import { render, screen, type RenderResult } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import DashboardLayout, { useDashboardContext } from './DashboardLayout';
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
  it('lists the three Phase 1 pages', () => {
    render_(<Sidebar />);
    expect(screen.getByRole('link', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Live monitoring' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Alarms & events' })).toBeInTheDocument();
  });

  it('marks the current page to assistive technology', () => {
    render_(<Sidebar />, '/alarms');
    expect(screen.getByRole('link', { name: 'Alarms & events' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current');
  });
});

describe('TopBar', () => {
  const plant = plants[0];
  const tank = plant.tanks[0];

  it('shows the plant and tank selected', () => {
    render_(
      <TopBar
        plants={plants}
        plant={plant}
        tank={tank}
        onPlantChange={() => {}}
        onTankChange={() => {}}
      />,
    );

    expect(screen.getByLabelText('Plant')).toHaveValue(plant.id);
    expect(screen.getByLabelText('Tank')).toHaveValue(tank.id);
  });

  it('asks for a plant change when a different plant is chosen', async () => {
    let chosen: string | null = null;
    render_(
      <TopBar
        plants={plants}
        plant={plant}
        tank={tank}
        onPlantChange={(id) => {
          chosen = id;
        }}
        onTankChange={() => {}}
      />,
    );

    await userEvent.selectOptions(screen.getByLabelText('Plant'), plants[1].id);
    expect(chosen).toBe(plants[1].id);
  });

  it('shows live or not live, worded, not only in colour', () => {
    const { unmount } = render_(
      <TopBar plants={plants} plant={plant} tank={tank} onPlantChange={() => {}} onTankChange={() => {}} isLive />,
    );
    expect(screen.getByText('Live')).toBeInTheDocument();
    unmount();

    render_(
      <TopBar
        plants={plants}
        plant={plant}
        tank={tank}
        onPlantChange={() => {}}
        onTankChange={() => {}}
        isLive={false}
      />,
    );
    expect(screen.getByText('Not live')).toBeInTheDocument();
  });

  it('says it is waiting for data before the first update arrives', () => {
    render_(
      <TopBar
        plants={plants}
        plant={plant}
        tank={tank}
        onPlantChange={() => {}}
        onTankChange={() => {}}
        lastUpdatedUnixMs={null}
      />,
    );
    expect(screen.getByText('Waiting for data')).toBeInTheDocument();
  });

  it('toggles the theme and labels the toggle for the theme it will switch to', async () => {
    render_(
      <TopBar plants={plants} plant={plant} tank={tank} onPlantChange={() => {}} onTankChange={() => {}} />,
    );

    const toggle = screen.getByRole('button', { name: 'Switch to the day theme' });
    await userEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Switch to the night theme' })).toBeInTheDocument();
  });
});

describe('DashboardLayout', () => {
  function Probe(): JSX.Element {
    const { plant, tank } = useDashboardContext();
    return <div>{`${plant.name} / ${tank.name}`}</div>;
  }

  function renderLayout(): RenderResult {
    return render_(
      <Routes>
        <Route element={<DashboardLayout />}>
          <Route path="/" element={<Probe />} />
        </Route>
      </Routes>,
    );
  }

  it('gives the page the first plant and its first tank', () => {
    renderLayout();
    const { name: plantName } = plants[0];
    const { name: tankName } = plants[0].tanks[0];
    expect(screen.getByText(`${plantName} / ${tankName}`)).toBeInTheDocument();
  });

  // Switching plant has to switch tank too: a tank from the old plant is not
  // necessarily on the new one.
  it('falls back to the new plant\'s first tank when the plant changes', async () => {
    renderLayout();

    await userEvent.selectOptions(screen.getByLabelText('Plant'), plants[1].id);

    const { name: plantName } = plants[1];
    const { name: tankName } = plants[1].tanks[0];
    expect(screen.getByText(`${plantName} / ${tankName}`)).toBeInTheDocument();
  });

  it('lets the tank be changed within a plant', async () => {
    renderLayout();

    const secondTank = plants[0].tanks[1];
    await userEvent.selectOptions(screen.getByLabelText('Tank'), secondTank.id);

    expect(screen.getByText(`${plants[0].name} / ${secondTank.name}`)).toBeInTheDocument();
  });
});
