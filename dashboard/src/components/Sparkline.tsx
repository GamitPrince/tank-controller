export type SparkKind = 'area' | 'bars' | 'meter';

interface SparklineProps {
  kind: SparkKind;
  /** The series to draw. A short run is fine; an empty one draws nothing. */
  points: readonly number[];
  /** Any CSS colour. The caller passes a token, not a literal. */
  color: string;
  width?: number;
  height?: number;
}

const DEFAULT_WIDTH = 72;
const DEFAULT_HEIGHT = 30;

function scale(points: readonly number[], height: number): number[] {
  const min = Math.min(...points);
  const max = Math.max(...points);
  // A flat series would divide by zero; draw it down the middle instead.
  const span = max - min || 1;
  return points.map((value) => height - ((value - min) / span) * height);
}

/**
 * The small trend mark beside a headline figure.
 *
 * It is decoration for the figure next to it, never the only place a value
 * appears, so it carries no axis, no label and no accessible name.
 */
export default function Sparkline({
  kind,
  points,
  color,
  width = DEFAULT_WIDTH,
  height = DEFAULT_HEIGHT,
}: SparklineProps): JSX.Element | null {
  if (points.length === 0) return null;

  if (kind === 'meter') {
    return (
      <svg width={width} height={6} viewBox={`0 0 ${width} 6`} aria-hidden focusable="false">
        <rect x="0" y="1" width={width} height="4" rx="2" fill={color} opacity="0.35" />
      </svg>
    );
  }

  const ys = scale(points, height);
  const step = width / Math.max(points.length - 1, 1);

  if (kind === 'bars') {
    const barWidth = Math.max(step - 2, 1);
    return (
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        aria-hidden
        focusable="false"
      >
        {ys.map((y, index) => (
          <rect
            key={index}
            x={index * step}
            y={y}
            width={barWidth}
            height={Math.max(height - y, 1)}
            rx="1"
            fill={color}
            opacity="0.75"
          />
        ))}
      </svg>
    );
  }

  const line = ys.map((y, index) => `${index === 0 ? 'M' : 'L'}${index * step},${y}`).join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden
      focusable="false"
    >
      <path d={`${line} L${width},${height} L0,${height} Z`} fill={color} opacity="0.14" />
      <path d={line} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}
