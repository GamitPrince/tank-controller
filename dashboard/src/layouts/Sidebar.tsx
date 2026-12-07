import { NavLink } from 'react-router-dom';
import { navSections, type NavItem } from './navigation';

const ICON_SIZE = 18;

interface SidebarProps {
  /** Standing alarms. Drives the dot beside Alarms & Events. */
  raisedAlarmCount: number;
  /** Closes the drawer after a tap. Only passed on the mobile drawer. */
  onNavigate?: () => void;
}

function itemClasses(isActive: boolean): string {
  // 13px rather than 14: "Devices & Gateways" and "Users & Permissions" both
  // have to fit the rail's width without being clipped.
  const base =
    'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors touch-target';
  return isActive
    ? `${base} surface-accent-wash text-accent font-medium`
    : `${base} text-ink hover:bg-black/[0.03]`;
}

function Item({
  item,
  alarmCount,
  onNavigate,
}: {
  item: NavItem;
  alarmCount: number;
  onNavigate?: () => void;
}): JSX.Element {
  const Icon = item.icon;
  const showDot = item.showsAlarmDot === true && alarmCount > 0;

  return (
    <li>
      <NavLink
        to={item.path}
        end={item.path === '/'}
        onClick={onNavigate}
        className={({ isActive }): string => itemClasses(isActive)}
      >
        <Icon size={ICON_SIZE} strokeWidth={1.75} aria-hidden className="shrink-0" />
        <span className="flex-1 truncate">{item.label}</span>
        {showDot && (
          // The label carries the count for a screen reader; the dot is the
          // glance-level repeat of it, never the only carrier.
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: 'var(--color-accent)' }}
            aria-label={`${alarmCount} standing`}
            role="img"
          />
        )}
      </NavLink>
    </li>
  );
}

export default function Sidebar({ raisedAlarmCount, onNavigate }: SidebarProps): JSX.Element {
  return (
    <nav
      aria-label="Main"
      className="surface-rail border-edge flex h-full w-[198px] shrink-0 flex-col border-r"
    >
      <div className="flex items-center gap-2.5 px-4 py-5">
        <span
          aria-hidden
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full"
          style={{
            background: 'linear-gradient(135deg, var(--color-accent-wash), var(--color-accent))',
          }}
        />
        <span className="min-w-0">
          <span className="text-value block text-base font-semibold leading-tight">Tank-AI</span>
          <span className="text-muted block text-xs leading-tight">Industrial Intelligence</span>
        </span>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-4">
        {navSections.map((section) => (
          <div key={section.heading ?? 'primary'} className={section.heading ? 'mt-4' : ''}>
            {section.heading && (
              <>
                <hr className="border-edge mx-2 mb-3" />
                <h2 className="text-muted px-3 pb-1 text-xs uppercase tracking-wide">
                  {section.heading}
                </h2>
              </>
            )}
            <ul className="space-y-0.5">
              {section.items.map((item) => (
                <Item
                  key={item.path}
                  item={item}
                  alarmCount={raisedAlarmCount}
                  onNavigate={onNavigate}
                />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
