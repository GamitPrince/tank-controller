import Card from '@/components/Card';
import { navItemForPath } from '@/layouts/navigation';

interface PlaceholderPageProps {
  path: string;
}

/**
 * A destination the sidebar offers that Phase 1 does not build yet.
 *
 * It says so plainly rather than showing an empty screen or invented figures:
 * a screen must not imply data we do not have.
 */
export default function PlaceholderPage({ path }: PlaceholderPageProps): JSX.Element {
  const item = navItemForPath(path);

  return (
    <Card>
      <p className="text-value text-sm font-medium">{item?.title ?? 'Not built yet'}</p>
      <p className="text-muted mt-1 text-sm">
        This screen is not part of Phase 1. Nothing is shown here because there is no data for
        it yet.
      </p>
    </Card>
  );
}
