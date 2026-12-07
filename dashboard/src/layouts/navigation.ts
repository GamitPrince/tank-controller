// The sidebar's sections, kept apart from the component that draws them so a
// route change is a data edit rather than a markup edit.
//
// Phase 1 is read-only monitoring, so every destination here reads. None of
// them commands a device.

import {
  Bell,
  BarChart3,
  Cpu,
  FileText,
  Gauge,
  LayoutGrid,
  Settings,
  Activity,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  /** The page's own heading, which is not always the nav label. */
  title: string;
  subtitle: string;
  /** Draws the unread dot. Set from live alarm counts, not hard-coded. */
  showsAlarmDot?: boolean;
}

export interface NavSection {
  /** Omitted on the first section, which needs no heading. */
  heading?: string;
  items: NavItem[];
}

export const navSections: readonly NavSection[] = [
  {
    items: [
      {
        label: 'Overview',
        path: '/',
        icon: LayoutGrid,
        title: 'Overview',
        subtitle: 'Real-time tank monitoring and system status',
      },
      {
        label: 'Tanks',
        path: '/tanks',
        icon: Gauge,
        title: 'Tanks',
        subtitle: 'Every tank this account can see',
      },
      {
        label: 'Live Monitoring',
        path: '/live',
        icon: Activity,
        title: 'Live Monitoring',
        subtitle: 'Every signal the device reports, as it arrives',
      },
      {
        label: 'Historical Data',
        path: '/history',
        icon: BarChart3,
        title: 'Historical Data',
        subtitle: 'Per-minute summaries and the raw archive',
      },
      {
        label: 'Alarms & Events',
        path: '/alarms',
        icon: Bell,
        title: 'Alarms & Events',
        subtitle: 'Advisory reports from the cloud, newest first',
        showsAlarmDot: true,
      },
      {
        label: 'Devices & Gateways',
        path: '/devices',
        icon: Cpu,
        title: 'Devices & Gateways',
        subtitle: 'Controllers, links and what they last sent',
      },
      {
        label: 'Reports',
        path: '/reports',
        icon: FileText,
        title: 'Reports',
        subtitle: 'Scheduled and on-demand exports',
      },
    ],
  },
  {
    heading: 'Administration',
    items: [
      {
        label: 'Users & Permissions',
        path: '/users',
        icon: Users,
        title: 'Users & Permissions',
        subtitle: 'Who can see which plants and tanks',
      },
      {
        label: 'Settings',
        path: '/settings',
        icon: Settings,
        title: 'Settings',
        subtitle: 'Thresholds, level configuration and display',
      },
    ],
  },
] as const;

/** The nav item for a path, so a page's heading comes from one place. */
export function navItemForPath(path: string): NavItem | undefined {
  return navSections.flatMap((section) => section.items).find((item) => item.path === path);
}
