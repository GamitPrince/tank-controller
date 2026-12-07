import { useMemo, useState } from 'react';
import { Outlet, useOutletContext } from 'react-router-dom';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import { plants } from '@/api/fixtures';
import type { Plant, Tank } from '@/types/index';

export interface DashboardContext {
  plant: Plant;
  tank: Tank;
}

/** The plant and tank the top bar has selected, for the page being shown. */
export function useDashboardContext(): DashboardContext {
  return useOutletContext<DashboardContext>();
}

export default function DashboardLayout(): JSX.Element {
  const [plantId, setPlantId] = useState(plants[0].id);
  const [tankId, setTankId] = useState(plants[0].tanks[0].id);

  const plant = useMemo(
    () => plants.find((candidate) => candidate.id === plantId) ?? plants[0],
    [plantId],
  );

  // The selected tank may belong to the plant that was showing a moment ago,
  // so fall back to the new plant's first tank rather than showing a tank
  // that is not in it.
  const tank = useMemo(
    () => plant.tanks.find((candidate) => candidate.id === tankId) ?? plant.tanks[0],
    [plant, tankId],
  );

  const handlePlantChange = (nextPlantId: string): void => {
    setPlantId(nextPlantId);
    const nextPlant = plants.find((candidate) => candidate.id === nextPlantId);
    if (nextPlant) setTankId(nextPlant.tanks[0].id);
  };

  return (
    <div className="surface-page flex min-h-screen">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          plants={plants}
          plant={plant}
          tank={tank}
          onPlantChange={handlePlantChange}
          onTankChange={setTankId}
        />
        <main className="min-w-0 flex-1 overflow-y-auto p-md">
          <Outlet context={{ plant, tank } satisfies DashboardContext} />
        </main>
      </div>
    </div>
  );
}
