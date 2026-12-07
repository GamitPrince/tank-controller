import { stateColor, stateNeedsDashedEdge, type SignalState } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeContext';

interface StatusIndicatorProps {
  state: SignalState;
  /** The word the dot stands for, read out to assistive technology. */
  label: string;
  size?: 'sm' | 'md' | 'lg';
}

const sizePx = { sm: 8, md: 12, lg: 16 } as const;

/**
 * A state as a dot. The dot never travels alone: `label` names the state, and
 * a state that is not current also carries a dashed edge, so the meaning
 * survives monochrome and colour deficiency.
 */
export default function StatusIndicator({
  state,
  label,
  size = 'md',
}: StatusIndicatorProps): JSX.Element {
  const { theme } = useTheme();
  const { color } = stateColor(state, theme);
  const dashed = stateNeedsDashedEdge(state);
  const px = sizePx[size];

  return (
    <span
      role="img"
      aria-label={label}
      data-state={state}
      className="inline-block flex-shrink-0 rounded-full"
      style={{
        width: px,
        height: px,
        backgroundColor: dashed ? 'transparent' : color,
        border: dashed ? `2px dashed ${color}` : undefined,
      }}
    />
  );
}
