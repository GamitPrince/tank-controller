interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /**
   * `selected` marks the active choice in a group, such as a time range.
   * `primary` is the one thing to press on a screen, 56 px high.
   */
  variant?: 'default' | 'selected' | 'primary';
  children: React.ReactNode;
}

const EMPHASIS = {
  default: 'text-ink border-edge font-medium border opacity-80 hover:opacity-100',
  selected: 'text-ink border-edge font-semibold border-2',
  primary: 'surface-ink min-h-14 text-lg font-semibold',
};

/**
 * Buttons stay neutral: colour on this dashboard means something is wrong, so
 * a control gets its emphasis from weight and a border, not from a hue.
 *
 * `touch-target` keeps it tappable with gloves on (ADR-0008).
 */
export default function Button({
  variant = 'default',
  className = '',
  children,
  ...rest
}: ButtonProps): JSX.Element {
  return (
    <button
      type="button"
      aria-pressed={variant === 'selected' ? true : undefined}
      className={`touch-target rounded-md px-md py-sm transition-opacity ${EMPHASIS[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
