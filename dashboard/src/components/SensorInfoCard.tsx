import { stateColor, type SignalState } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeContext';

export interface SensorInfoCardProps {
  /** The tag as the plant knows it, e.g. "TE Upper A" or "LSHH (DI-1)". */
  name: string;
  /** Wiring and identity, e.g. ["CS-1", "ID 2001"]. Joined with a dot. */
  meta: readonly string[];
  /** The formatted reading, or null when the sensor reports no figure. */
  value: string | null;
  state: SignalState;
  /** The state as a word, for the dot's accessible name. */
  stateWord: string;
  /** Marks a reading that is not current with a dashed edge. */
  dashedEdge?: boolean;
}

/**
 * One sensor's box beside the tank mimic.
 *
 * The dot repeats the state that `stateWord` names, so the box still reads
 * without colour; a reading that is not current carries a dashed edge too.
 */
export default function SensorInfoCard({
  name,
  meta,
  value,
  state,
  stateWord,
  dashedEdge = false,
}: SensorInfoCardProps): JSX.Element {
  const { theme } = useTheme();
  const { color } = stateColor(state, theme);

  return (
    <div
      data-state={state}
      className="surface-panel rounded-lg px-2.5 py-1.5 shadow-sm"
      style={dashedEdge ? { borderStyle: 'dashed' } : undefined}
    >
      <p className="flex items-center gap-1.5">
        <span
          role="img"
          aria-label={stateWord}
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: color }}
        />
        <span className="text-value truncate text-xs font-medium">{name}</span>
      </p>
      <p className="text-muted mt-0.5 truncate text-[10px] leading-tight">{meta.join(' · ')}</p>
      {value !== null && (
        <p className="text-value mt-0.5 text-xs font-semibold tabular-nums">{value}</p>
      )}
    </div>
  );
}
