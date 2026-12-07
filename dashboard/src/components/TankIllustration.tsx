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

const CX = (BODY_LEFT + BODY_RIGHT) / 2;
const RX = (BODY_RIGHT - BODY_LEFT) / 2;

/** The shell outline: domed top, straight sides, domed bottom. */
const SHELL_PATH = `M${BODY_LEFT},${BODY_TOP}
  A${RX},${CAP_RY} 0 0 1 ${BODY_RIGHT},${BODY_TOP}
  L${BODY_RIGHT},${BODY_BOTTOM}
  A${RX},${CAP_RY} 0 0 1 ${BODY_LEFT},${BODY_BOTTOM}
  Z`;

/** Welded plate seams, drawn as the front half of an ellipse at each height. */
const SEAM_HEIGHTS = [116, 184, 252];

/**
 * Gradients and the clip that keeps everything inside the shell.
 *
 * The product is filled with the theme's own colour and shaded by an overlay,
 * rather than by a gradient of its own: one light direction then serves the
 * steel and the product alike, in either theme.
 */
function Defs(): JSX.Element {
  return (
    <defs>
      <linearGradient id="tank-shell" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#848d88" />
        <stop offset="10%" stopColor="#b9c0bc" />
        <stop offset="24%" stopColor="#f2f5f3" />
        <stop offset="40%" stopColor="#dde2df" />
        <stop offset="68%" stopColor="#c2c9c5" />
        <stop offset="88%" stopColor="#99a19c" />
        <stop offset="100%" stopColor="#7d8681" />
      </linearGradient>

      <linearGradient id="tank-round" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#000000" stopOpacity="0.34" />
        <stop offset="9%" stopColor="#000000" stopOpacity="0.12" />
        <stop offset="23%" stopColor="#ffffff" stopOpacity="0.26" />
        <stop offset="38%" stopColor="#ffffff" stopOpacity="0.07" />
        <stop offset="60%" stopColor="#000000" stopOpacity="0.06" />
        <stop offset="86%" stopColor="#000000" stopOpacity="0.26" />
        <stop offset="100%" stopColor="#000000" stopOpacity="0.4" />
      </linearGradient>

      <linearGradient id="tank-floor" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#000000" stopOpacity="0" />
        <stop offset="100%" stopColor="#000000" stopOpacity="0.22" />
      </linearGradient>

      <radialGradient id="tank-head" cx="38%" cy="30%" r="78%">
        <stop offset="0%" stopColor="#fdfefd" />
        <stop offset="55%" stopColor="#e2e7e4" />
        <stop offset="100%" stopColor="#b6beb9" />
      </radialGradient>

      <clipPath id="tank-body">
        <path d={SHELL_PATH} />
      </clipPath>
    </defs>
  );
}

/** Nozzle, manway and drain, so the vessel reads as plant equipment. */
function Fittings(): JSX.Element {
  return (
    <>
      <rect x="92" y="14" width="16" height="22" rx="2" fill="#7f8884" />
      <rect x="92" y="14" width="5" height="22" rx="2" fill="#ffffff" opacity="0.28" />
      <rect x="84" y="8" width="32" height="9" rx="3" fill="#6d7571" />
      <rect x="56" y="30" width="14" height="10" rx="2" fill="#8d9591" />
      <rect x="150" y="286" width="12" height="12" rx="2" fill="#f4f6f5" stroke="#9aa29d" />
    </>
  );
}

/** The product, shaded dark where the vessel turns away at the bottom. */
function Product({ fillTop, fillHeight }: { fillTop: number; fillHeight: number }): JSX.Element {
  return (
    <g clipPath="url(#tank-body)">
      <rect
        x={BODY_LEFT}
        y={fillTop}
        width={BODY_RIGHT - BODY_LEFT}
        height={fillHeight}
        fill="var(--color-vessel-material)"
      />
      <rect
        x={BODY_LEFT}
        y={BODY_BOTTOM - 46}
        width={BODY_RIGHT - BODY_LEFT}
        height="46"
        fill="url(#tank-floor)"
      />
      {/* The surface, seen slightly from above: a lighter ellipse with the
          far rim darker, which is what makes the fill read as a depth. */}
      <ellipse cx={CX} cy={fillTop} rx={RX} ry="7" fill="#ffffff" opacity="0.16" />
      <path
        d={`M${BODY_LEFT},${fillTop} A${RX},7 0 0 1 ${BODY_RIGHT},${fillTop}`}
        fill="none"
        stroke="#000000"
        strokeOpacity="0.18"
        strokeWidth="1.5"
      />
    </g>
  );
}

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
      <Defs />

      {/* The shadow it casts, which sets the vessel on a surface. */}
      <ellipse cx={CX} cy="320" rx="62" ry="6" fill="#000000" opacity="0.1" />

      <Fittings />

      <path d={SHELL_PATH} fill="url(#tank-shell)" stroke="#8f9893" strokeWidth="1" />

      {clamped > 0 && <Product fillTop={fillTop} fillHeight={fillHeight} />}

      {/* One light across the whole vessel, steel and product alike. */}
      <path d={SHELL_PATH} fill="url(#tank-round)" />

      {SEAM_HEIGHTS.map((y) => (
        <path
          key={y}
          d={`M${BODY_LEFT},${y} A${RX},11 0 0 0 ${BODY_RIGHT},${y}`}
          fill="none"
          stroke="#000000"
          strokeOpacity="0.09"
          strokeWidth="1"
          clipPath="url(#tank-body)"
        />
      ))}

      {/* Top head, drawn over the fill so the dome still reads. */}
      <ellipse
        cx={CX}
        cy={BODY_TOP}
        rx={RX}
        ry={CAP_RY}
        fill="url(#tank-head)"
        stroke="#a7afaa"
        strokeWidth="1"
      />
      <ellipse cx={CX} cy={BODY_TOP} rx={RX - 11} ry={CAP_RY - 4} fill="none" stroke="#c9d0cc" />

      {/* Outline, over everything, so the vessel keeps a crisp edge. */}
      <path
        d={`M${BODY_LEFT},${BODY_TOP}
            L${BODY_LEFT},${BODY_BOTTOM}
            A${RX},${CAP_RY} 0 0 0 ${BODY_RIGHT},${BODY_BOTTOM}
            L${BODY_RIGHT},${BODY_TOP}`}
        fill="none"
        stroke="#8f9893"
        strokeWidth="1.25"
      />

      {levelPct !== null && clamped > 18 && (
        <text textAnchor="middle" x={CX} y={fillTop + fillHeight / 2} fill="#ffffff">
          <tspan x={CX} fontSize="26" fontWeight="600">
            {levelText}
          </tspan>
          <tspan x={CX} dy="20" fontSize="11" opacity="0.9">
            Liquid Level
          </tspan>
        </text>
      )}
    </svg>
  );
}
