import { ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps {
  /** Shown above the control. Also names it for a screen reader. */
  label: string;
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  className?: string;
}

/**
 * A native select behind the dashboard's own chrome.
 *
 * It stays a real `<select>` so the keyboard, the screen reader and a tablet's
 * own picker all work without being reimplemented; the chevron is drawn on top
 * and the control's own arrow is hidden.
 */
export default function Select({
  label,
  value,
  options,
  onChange,
  className = '',
}: SelectProps): JSX.Element {
  return (
    <label className={`block ${className}`}>
      <span className="text-muted mb-1 block text-xs">{label}</span>
      <span className="relative block">
        <select
          value={value}
          onChange={(event): void => onChange(event.target.value)}
          className="surface-panel text-value border-edge touch-target w-full appearance-none rounded-lg border py-2 pl-3 pr-8 text-sm"
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown
          size={15}
          aria-hidden
          className="text-muted pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2"
        />
      </span>
    </label>
  );
}
