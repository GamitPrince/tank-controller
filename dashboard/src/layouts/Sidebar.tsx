import { NavLink } from 'react-router-dom';

const NAV_ITEMS = [
  { to: '/overview', label: 'Overview' },
  { to: '/live-monitoring', label: 'Live monitoring' },
  { to: '/alarms', label: 'Alarms & events' },
] as const;

export default function Sidebar(): JSX.Element {
  return (
    <aside className="surface-panel flex w-56 flex-shrink-0 flex-col border-y-0 border-l-0">
      <div className="border-edge border-b p-md">
        <span className="text-value text-lg font-bold">Tank-AI</span>
      </div>

      <nav aria-label="Main" className="flex-1 p-sm">
        <ul className="space-y-xs">
          {NAV_ITEMS.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                className={({ isActive }) =>
                  [
                    'text-ink touch-target flex items-center rounded px-md py-sm text-sm',
                    // The active page is marked by weight and a rule, not by a
                    // colour: colour on this dashboard means something is wrong.
                    isActive ? 'font-semibold border-l-4 border-current' : 'opacity-80',
                  ].join(' ')
                }
              >
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div className="border-edge border-t p-md">
        <p className="text-ink text-xs opacity-70">Signed in as operator</p>
        <p className="text-ink text-xs opacity-50">Sign-in is a placeholder</p>
      </div>
    </aside>
  );
}
