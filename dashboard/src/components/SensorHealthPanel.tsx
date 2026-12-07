import { Activity, Gauge, Layers, Thermometer, type LucideIcon } from 'lucide-react';
import Card from './Card';
import Badge from './Badge';
import type { SensorHealth } from '@/types/index';
import type { SignalState } from '@/theme/colors';

interface SensorHealthPanelProps {
  health: SensorHealth;
}

interface HealthRow {
  label: string;
  icon: LucideIcon;
  healthy: number;
  total: number;
  /** The overall row is ruled off and weighted, as a total should be. */
  isTotal?: boolean;
}

function stateFor(healthy: number, total: number): SignalState {
  if (healthy === total) return 'good';
  return healthy === 0 ? 'fault' : 'warning';
}

function wordFor(healthy: number, total: number): string {
  if (healthy === total) return 'Healthy';
  return healthy === 0 ? 'None reporting' : 'Degraded';
}

function Row({ label, icon: Icon, healthy, total, isTotal = false }: HealthRow): JSX.Element {
  const state = stateFor(healthy, total);

  return (
    <li
      className={`flex items-center gap-2 py-1.5 ${
        isTotal ? 'surface-page border-edge mt-1 rounded-lg border px-2' : ''
      }`}
    >
      <Icon size={15} strokeWidth={1.75} aria-hidden className="text-muted shrink-0" />
      {/* The label is the only part allowed to give up width: the count and
          the word both have to stay whole. */}
      <span
        className={`min-w-0 flex-1 truncate text-[13px] ${
          isTotal ? 'text-value font-medium' : 'text-ink'
        }`}
      >
        {isTotal ? label : `${label} (${total})`}
      </span>
      <span className="text-value shrink-0 text-[13px] font-semibold tabular-nums">
        {healthy} / {total}
      </span>
      <Badge state={state}>{wordFor(healthy, total)}</Badge>
    </li>
  );
}

/**
 * How many sensors of each kind are reporting a trustworthy value.
 *
 * A failed sensor is counted out, never filled in from its pair: the counts
 * say what is actually reporting.
 */
export default function SensorHealthPanel({ health }: SensorHealthPanelProps): JSX.Element {
  const { temperatureSensors, levelTransmitters, levelSwitches } = health;
  const healthy =
    temperatureSensors.healthy + levelTransmitters.healthy + levelSwitches.healthy;
  const total = temperatureSensors.total + levelTransmitters.total + levelSwitches.total;

  return (
    <Card title="Sensor Health">
      <ul className="divide-edge divide-y">
        <Row
          label="Temperature"
          icon={Thermometer}
          healthy={temperatureSensors.healthy}
          total={temperatureSensors.total}
        />
        <Row
          label="Level Transmitters"
          icon={Gauge}
          healthy={levelTransmitters.healthy}
          total={levelTransmitters.total}
        />
        <Row
          label="Digital Switches"
          icon={Activity}
          healthy={levelSwitches.healthy}
          total={levelSwitches.total}
        />
      </ul>
      <ul>
        <Row label="Overall" icon={Layers} healthy={healthy} total={total} isTotal />
      </ul>
    </Card>
  );
}
