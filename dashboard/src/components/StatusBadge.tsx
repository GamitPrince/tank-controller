interface StatusBadgeProps {
  count: number | null;
}

export default function StatusBadge({ count }: StatusBadgeProps): JSX.Element {
  if (count === null) {
    return (
      <div className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-mid text-xs font-semibold text-ink">
        —
      </div>
    );
  }

  let bgColor: string;
  if (count === 0) {
    bgColor = 'bg-success'; // green
  } else if (count <= 3) {
    bgColor = 'bg-warning'; // orange
  } else {
    bgColor = 'bg-error'; // red
  }

  return (
    <div className={`inline-flex h-8 w-8 items-center justify-center rounded-full ${bgColor} text-xs font-semibold text-white`}>
      {count}
    </div>
  );
}
