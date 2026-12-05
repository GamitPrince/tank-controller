interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** `selected` marks the active choice in a group, such as a time range. */
  variant?: 'default' | 'selected';
  children: React.ReactNode;
}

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
  const emphasis =
    variant === 'selected'
      ? 'font-semibold border-2'
      : 'font-medium border opacity-80 hover:opacity-100';

  return (
    <button
      type="button"
      aria-pressed={variant === 'selected' ? true : undefined}
      className={`text-ink border-edge touch-target rounded-md px-md py-sm transition-opacity ${emphasis} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
