import Button from '@/components/Button';
import StatusIndicator from '@/components/StatusIndicator';
import { useTheme } from '@/theme/ThemeContext';
import type { Plant, Tank } from '@/types/index';
import { formatTimeOfDay } from '@/format';

interface TopBarProps {
  plants: readonly Plant[];
  plant: Plant;
  tank: Tank;
  onPlantChange: (plantId: string) => void;
  onTankChange: (tankId: string) => void;
  /** When the newest values arrived, or null before the first response. */
  lastUpdatedUnixMs?: number | null;
  /** False when the newest values are no longer current. */
  isLive?: boolean;
}

function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { id: string; name: string }[];
  onChange: (id: string) => void;
}): JSX.Element {
  return (
    <label className="flex items-center gap-sm">
      <span className="text-ink text-xs opacity-70">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="text-ink border-edge touch-target rounded border bg-transparent px-sm text-sm"
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function TopBar({
  plants,
  plant,
  tank,
  onPlantChange,
  onTankChange,
  lastUpdatedUnixMs = null,
  isLive = true,
}: TopBarProps): JSX.Element {
  const { theme, toggleTheme } = useTheme();

  return (
    <header className="surface-panel flex flex-wrap items-center justify-between gap-md border-x-0 border-t-0 px-md py-sm">
      <div className="flex flex-wrap items-center gap-md">
        <Select label="Plant" value={plant.id} options={plants} onChange={onPlantChange} />
        <Select label="Tank" value={tank.id} options={plant.tanks} onChange={onTankChange} />
      </div>

      <div className="flex flex-wrap items-center gap-md">
        <span className="flex items-center gap-sm">
          <StatusIndicator
            state={isLive ? 'good' : 'stale'}
            label={isLive ? 'Data is live' : 'Data is not current'}
            size="sm"
          />
          <span className="text-ink text-sm">{isLive ? 'Live' : 'Not live'}</span>
        </span>

        <span className="text-ink text-xs opacity-70">
          {lastUpdatedUnixMs === null
            ? 'Waiting for data'
            : `Updated ${formatTimeOfDay(lastUpdatedUnixMs)}`}
        </span>

        <Button
          onClick={toggleTheme}
          aria-label={theme === 'night' ? 'Switch to the day theme' : 'Switch to the night theme'}
        >
          {theme === 'night' ? 'Day' : 'Night'}
        </Button>
      </div>
    </header>
  );
}
