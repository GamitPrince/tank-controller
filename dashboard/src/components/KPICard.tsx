import type { LucideIcon } from 'lucide-react';
import Sparkline, { type SparkKind } from './Sparkline';
import { stateColor, type SignalState } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeContext';

interface KPICardProps {
  icon: LucideIcon;
  label: string;
  /** Already formatted, including any unit. */
  value: string;
  state: SignalState;
  /** The word for the state, beside the dot. Colour is never alone. */
  stateWord: string;
  /** The trend mark on the right. Omit for a figure with no history. */
  spark?: { kind: SparkKind; points: readonly number[] };
  /** Overrides the spark's colour, for a figure that reads warm. */
  sparkColor?: string;
}

/**
 * One headline figure: icon, label, value, state, and a small trend mark.
 *
 * The figure itself is tinted only when the state needs attention, so a
 * glance down the row picks out the one card that is not normal.
 */
export default function KPICard({
  icon: Icon,
  label,
  value,
  state,
  stateWord,
  spark,
  sparkColor,
}: KPICardProps): JSX.Element {
  const { theme } = useTheme();
  const { color } = stateColor(state, theme);
  const tinted = state === 'warning' || state === 'fault';

  return (
    <section className="surface-panel flex items-center gap-3 rounded-xl p-4">
      <span
        aria-hidden
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg"
        style={{ backgroundColor: 'var(--color-accent-wash)', color: 'var(--color-accent)' }}
      >
        <Icon size={18} strokeWidth={1.75} />
      </span>

      <div className="min-w-0 flex-1">
        <p className="text-muted truncate text-xs">{label}</p>
        <p
          data-testid="kpi-value"
          className="mt-0.5 text-2xl font-semibold tabular-nums leading-tight"
          style={{ color: tinted ? color : 'var(--color-value)' }}
        >
          {value}
        </p>
        <p className="mt-1 flex items-center gap-1.5 text-xs" style={{ color }}>
          <span
            aria-hidden
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: color }}
          />
          <span className="truncate">{stateWord}</span>
        </p>
      </div>

      {spark && (
        <div className="hidden shrink-0 sm:block">
          <Sparkline kind={spark.kind} points={spark.points} color={sparkColor ?? color} />
        </div>
      )}
    </section>
  );
}
