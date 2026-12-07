import Card from './Card';
import Badge from './Badge';
import { stateColor, type SignalState } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeContext';

interface KPICardProps {
  label: string;
  /** Already formatted, including any unit. */
  value: string;
  state: SignalState;
  /** The word for the state, shown in the badge. */
  stateWord: string;
  /** How old the reading is, when that is known. */
  ageText?: string | null;
}

/**
 * One headline figure. A figure that is in a bad state is tinted; a normal
 * one stays the panel's own ink, so a glance at the row picks out only what
 * needs attention.
 */
export default function KPICard({
  label,
  value,
  state,
  stateWord,
  ageText,
}: KPICardProps): JSX.Element {
  const { theme } = useTheme();
  const tinted = state === 'warning' || state === 'fault';
  const { color } = stateColor(state, theme);

  return (
    <Card>
      <div className="text-ink text-sm opacity-80">{label}</div>
      <div
        className="mt-sm text-3xl font-bold tabular-nums"
        style={{ color: tinted ? color : undefined }}
        data-testid="kpi-value"
      >
        <span className={tinted ? undefined : 'text-value'}>{value}</span>
      </div>
      <div className="mt-md flex items-center justify-between gap-sm">
        <Badge state={state}>{stateWord}</Badge>
        {ageText && <span className="text-ink text-xs opacity-70">{ageText}</span>}
      </div>
    </Card>
  );
}
