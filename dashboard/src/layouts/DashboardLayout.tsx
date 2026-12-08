import { useCallback, useMemo, useState } from 'react';
import { Outlet, useLocation, useOutletContext } from 'react-router-dom';
import { X } from 'lucide-react';
import Sidebar from './Sidebar';
import DashboardHeader from './DashboardHeader';
import { navItemForPath } from './navigation';
import { apiConfig } from '@/api/client';
import { raisedAlarms, useAlarms } from '@/hooks/useAlarms';
import { useLatestData } from '@/hooks/useLatestData';
import type { AlarmEvent, LatestResponse, Plant, Tank } from '@/types/index';

export interface DashboardContext {
  plant: Plant;
  tank: Tank;
  latest: LatestResponse | null;
  alarms: AlarmEvent[];
  isLoading: boolean;
  error: string | null;
  /** Changes on every refresh, so a panel can refetch its data. */
  refreshNonce: number;
}

/** The plant, tank and newest readings the header has selected. */
export function useDashboardContext(): DashboardContext {
  return useOutletContext<DashboardContext>();
}

/** The plants the header offers: fixtures, or the one configured tank (S-137). */
const plants = apiConfig.plants;

export default function DashboardLayout(): JSX.Element {
  const [plantId, setPlantId] = useState(plants[0].id);
  const [tankId, setTankId] = useState(plants[0].tanks[0].id);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [isNavOpen, setNavOpen] = useState(false);
  const location = useLocation();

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

  // One poll for the whole shell: the header's clock and connection badge, the
  // sidebar's alarm dot and every page read the same response, so nothing on
  // screen can be a poll behind anything else.
  const { latest, isLoading, error } = useLatestData(tank.deviceId);
  const { alarms } = useAlarms(tank.id);

  const handlePlantChange = useCallback((nextPlantId: string): void => {
    setPlantId(nextPlantId);
    const nextPlant = plants.find((candidate) => candidate.id === nextPlantId);
    if (nextPlant) setTankId(nextPlant.tanks[0].id);
  }, []);

  const handleRefresh = useCallback((): void => {
    setRefreshNonce((nonce) => nonce + 1);
  }, []);

  const navItem = navItemForPath(location.pathname);
  const context: DashboardContext = {
    plant,
    tank,
    latest,
    alarms,
    isLoading,
    error,
    refreshNonce,
  };

  return (
    <div className="surface-page flex h-screen overflow-hidden">
      <div className="hidden lg:block">
        <Sidebar raisedAlarmCount={raisedAlarms(alarms).length} />
      </div>

      {isNavOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={(): void => setNavOpen(false)}
            className="absolute inset-0 bg-black/30"
          />
          <div className="relative z-10 h-full">
            <Sidebar
              raisedAlarmCount={raisedAlarms(alarms).length}
              onNavigate={(): void => setNavOpen(false)}
            />
            <button
              type="button"
              aria-label="Close navigation"
              onClick={(): void => setNavOpen(false)}
              className="text-ink absolute right-2 top-2 rounded p-1"
            >
              <X size={18} aria-hidden />
            </button>
          </div>
        </div>
      )}

      {/* The shell is the window: the header is fixed in it and the page
          below fills what is left, so a screen that fits needs no scroll. */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <DashboardHeader
          title={navItem?.title ?? 'Overview'}
          subtitle={navItem?.subtitle ?? ''}
          plant={plant}
          tank={tank}
          onPlantChange={handlePlantChange}
          onTankChange={setTankId}
          lastUpdatedUnixMs={latest?.timestamp_unix_ms ?? null}
          isConnected={error === null && latest !== null}
          onRefresh={handleRefresh}
          onOpenNav={(): void => setNavOpen(true)}
        />
        {/* A page that cannot fit (a narrow window, a stacked layout)
            scrolls here rather than being cut off. */}
        <main className="min-h-0 min-w-0 flex-1 overflow-auto px-4 pb-4 lg:px-6">
          <Outlet context={context} />
        </main>
      </div>
    </div>
  );
}
