interface TankIllustrationProps {
  /** How full the vessel is drawn, 0 to 100. Null leaves it empty. */
  levelPct: number | null;
  /** The figure printed on the fill, already formatted. */
  levelText: string;
}

// The drawing's own coordinate space. The caller scales it with CSS.
const W = 200;
const H = 330;

const BODY_TOP = 48;
const BODY_BOTTOM = 300;
const BODY_LEFT = 32;
const BODY_RIGHT = 168;
const BODY_HEIGHT = BODY_BOTTOM - BODY_TOP;
const CAP_RY = 20;

/**
 * The vessel itself: a vertical cylinder with domed ends, drawn to scale from
 * the level percentage.
 *
 * It is a mimic, not a gauge. The figure is printed on the fill because a
 * drawing alone cannot be read to a number, and an unknown level draws an
 * empty vessel rather than a guess.
 */
export default function TankIllustration({
  levelPct,
  levelText,
}: TankIllustrationProps): JSX.Element {
  const clamped = levelPct === null ? 0 : Math.min(Math.max(levelPct, 0), 100);
  const fillHeight = (clamped / 100) * BODY_HEIGHT;
  const fillTop = BODY_BOTTOM - fillHeight;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-full w-full"
      role="img"
      aria-label={`Tank mimic, ${levelPct === null ? 'level not known' : levelText}`}
    >
      <defs>
        <linearGradient id="tank-shell" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#9aa29d" />
          <stop offset="18%" stopColor="#d8dedb" />
          <stop offset="50%" stopColor="#eef1ef" />
          <stop offset="82%" stopColor="#c6cdc9" />
          <stop offset="100%" stopColor="#97a09b" />
        </linearGradient>
        <linearGradient id="tank-liquid" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--color-vessel-material)" stopOpacity="0.95" />
          <stop offset="45%" stopColor="var(--color-vessel-material)" />
          <stop offset="100%" stopColor="var(--color-vessel-material)" stopOpacity="0.8" />
        </linearGradient>
        <clipPath id="tank-body">
          <path
            d={`M${BODY_LEFT},${BODY_TOP}
                A${(BODY_RIGHT - BODY_LEFT) / 2},${CAP_RY} 0 0 1 ${BODY_RIGHT},${BODY_TOP}
                L${BODY_RIGHT},${BODY_BOTTOM}
                A${(BODY_RIGHT - BODY_LEFT) / 2},${CAP_RY} 0 0 1 ${BODY_LEFT},${BODY_BOTTOM}
                Z`}
          />
        </clipPath>
      </defs>

      {/* Top nozzle and manway, so the vessel reads as plant equipment. */}
      <rect x="92" y="14" width="16" height="22" rx="2" fill="#7f8884" />
      <rect x="84" y="8" width="32" height="9" rx="3" fill="#6d7571" />
      <rect x="56" y="30" width="14" height="10" rx="2" fill="#8d9591" />

      {/* Shell. */}
      <path
        d={`M${BODY_LEFT},${BODY_TOP}
            A${(BODY_RIGHT - BODY_LEFT) / 2},${CAP_RY} 0 0 1 ${BODY_RIGHT},${BODY_TOP}
            L${BODY_RIGHT},${BODY_BOTTOM}
            A${(BODY_RIGHT - BODY_LEFT) / 2},${CAP_RY} 0 0 1 ${BODY_LEFT},${BODY_BOTTOM}
            Z`}
        fill="url(#tank-shell)"
        stroke="#9aa29d"
        strokeWidth="1"
      />

      {/* Product. Clipped to the shell so the dome shapes the fill. */}
      <g clipPath="url(#tank-body)">
        <rect
          x={BODY_LEFT}
          y={fillTop}
          width={BODY_RIGHT - BODY_LEFT}
          height={fillHeight}
          fill="url(#tank-liquid)"
        />
        {clamped > 0 && (
          <ellipse
            cx={(BODY_LEFT + BODY_RIGHT) / 2}
            cy={fillTop}
            rx={(BODY_RIGHT - BODY_LEFT) / 2}
            ry="6"
            fill="var(--color-vessel-material)"
            opacity="0.65"
          />
        )}
      </g>

      {/* Top rim, drawn over the fill so the dome still reads. */}
      <ellipse
        cx={(BODY_LEFT + BODY_RIGHT) / 2}
        cy={BODY_TOP}
        rx={(BODY_RIGHT - BODY_LEFT) / 2}
        ry={CAP_RY}
        fill="#e4e8e6"
        stroke="#aab2ad"
        strokeWidth="1"
      />

      {/* Outline, over everything, so the vessel keeps a crisp edge. */}
      <path
        d={`M${BODY_LEFT},${BODY_TOP}
            L${BODY_LEFT},${BODY_BOTTOM}
            A${(BODY_RIGHT - BODY_LEFT) / 2},${CAP_RY} 0 0 0 ${BODY_RIGHT},${BODY_BOTTOM}
            L${BODY_RIGHT},${BODY_TOP}`}
        fill="none"
        stroke="#9aa29d"
        strokeWidth="1.25"
      />

      {/* Side drain, bottom right of the shell. */}
      <rect x="150" y="286" width="12" height="12" rx="2" fill="#ffffff" stroke="#9aa29d" />

      {levelPct !== null && clamped > 18 && (
        <text
          textAnchor="middle"
          x={(BODY_LEFT + BODY_RIGHT) / 2}
          y={fillTop + fillHeight / 2}
          fill="#ffffff"
        >
          <tspan x={(BODY_LEFT + BODY_RIGHT) / 2} fontSize="26" fontWeight="600">
            {levelText}
          </tspan>
          <tspan x={(BODY_LEFT + BODY_RIGHT) / 2} dy="20" fontSize="11" opacity="0.9">
            Liquid Level
          </tspan>
        </text>
      )}
    </svg>
  );
}
