import { Menu, RefreshCw } from 'lucide-react';
import Select from '@/components/Select';
import { plants } from '@/api/fixtures';
import type { Plant, Tank } from '@/types/index';

interface DashboardHeaderProps {
  title: string;
  subtitle: string;
  plant: Plant;
  tank: Tank;
  onPlantChange: (plantId: string) => void;
  onTankChange: (tankId: string) => void;
  /** Null until the first reading lands. */
  lastUpdatedUnixMs: number | null;
  /** False when the last fetch failed, so the badge must not read Connected. */
  isConnected: boolean;
  onRefresh: () => void;
  /** Opens the drawer. Only rendered below the sidebar's breakpoint. */
  onOpenNav: () => void;
}

function formatClock(unixMs: number): string {
  return new Date(unixMs).toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export default function DashboardHeader({
  title,
  subtitle,
  plant,
  tank,
  onPlantChange,
  onTankChange,
  lastUpdatedUnixMs,
  isConnected,
  onRefresh,
  onOpenNav,
}: DashboardHeaderProps): JSX.Element {
  const connectionWord = isConnected ? 'Live (Connected)' : 'No connection';
  const connectionState = isConnected ? 'good' : 'fault';

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-3 lg:px-6">
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={onOpenNav}
          aria-label="Open navigation"
          className="surface-panel border-edge touch-target grid shrink-0 place-items-center rounded-lg border lg:hidden"
        >
          <Menu size={18} aria-hidden />
        </button>
        <div>
          <h1 className="text-value text-xl font-semibold leading-tight">{title}</h1>
          <p className="text-muted mt-0.5 text-[13px]">{subtitle}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <Select
          label="Plant"
          value={plant.id}
          options={plants.map((p) => ({ value: p.id, label: p.name }))}
          onChange={onPlantChange}
          className="w-40"
        />
        <Select
          label="Tank"
          value={tank.id}
          options={plant.tanks.map((t) => ({ value: t.id, label: t.name }))}
          onChange={onTankChange}
          className="w-48"
        />

        <div className="flex items-center gap-3 pb-1.5">
          <span
            data-state={connectionState}
            className="surface-panel border-edge flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs"
            style={{ color: `var(--color-${isConnected ? 'accent' : 'ink'})` }}
          >
            <span
              aria-hidden
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: 'currentColor' }}
            />
            {connectionWord}
          </span>

          <span className="text-muted hidden text-xs xl:inline">
            Last updated: {lastUpdatedUnixMs === null ? '—' : formatClock(lastUpdatedUnixMs)}
          </span>

          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh now"
            className="surface-panel border-edge touch-target text-ink grid place-items-center rounded-lg border"
          >
            <RefreshCw size={16} aria-hidden />
          </button>
        </div>
      </div>
    </header>
  );
}
