import { stateColor, stateNeedsDashedEdge, type SignalState } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeContext';

interface BadgeProps {
  state: SignalState;
  /** The word for the state. Required: colour is never the only carrier. */
  children: React.ReactNode;
}

/** Only a state that needs attention is filled. See the note below. */
const filledStates: readonly SignalState[] = ['warning', 'fault'];

/**
 * A state as a labelled badge.
 *
 * Colour is reserved for what is wrong: `warning` and `fault` get a solid
 * fill, and every other state gets an outline in the state's own ink.
 * Painting a healthy plant in green fields is how an operator stops seeing
 * colour at all, so `good` is deliberately quiet.
 *
 * The colour comes from the token module rather than a Tailwind class so
 * there is one place a state's colour is decided.
 */
export default function Badge({ state, children }: BadgeProps): JSX.Element {
  const { theme } = useTheme();
  const { color, onColor } = stateColor(state, theme);
  const filled = filledStates.includes(state);
  const dashed = stateNeedsDashedEdge(state);

  return (
    <span
      data-state={state}
      data-filled={filled}
      className="inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium"
      style={
        filled
          ? { backgroundColor: color, color: onColor }
          : { color, border: `1px ${dashed ? 'dashed' : 'solid'} ${color}` }
      }
    >
      {children}
    </span>
  );
}
