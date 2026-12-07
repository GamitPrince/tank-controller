interface CardProps {
  /** Heading for the panel. Omit for a panel that needs no heading. */
  title?: string;
  /** Shown on the heading row, opposite the title. */
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export default function Card({ title, action, children, className = '' }: CardProps): JSX.Element {
  return (
    <section className={`surface-panel rounded-lg p-md ${className}`}>
      {(title || action) && (
        <header className="mb-md flex items-center justify-between gap-md">
          {title && <h2 className="text-ink text-lg font-semibold">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}
