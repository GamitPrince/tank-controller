import Card from './Card';
import { DIGITAL_CHANNEL_COUNT, SPARE_CHANNEL, signalOnChannel } from '@/signals/catalog';
import { NO_VALUE, present } from '@/signals/present';
import { stateColor, type SignalState } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeContext';
import type { LatestResponse } from '@/api/types';

interface DigitalInputsGridProps {
  latest: LatestResponse;
}

interface ChannelView {
  channel: number;
  /** What the contact reads now. Null on the spare channel or with no data. */
  active: boolean | null;
  /** The signal's own label, for the title and the screen-reader text. */
  label: string;
  state: SignalState;
  word: string;
}

function readChannels(latest: LatestResponse): ChannelView[] {
  return Array.from({ length: DIGITAL_CHANNEL_COUNT }, (_, index) => {
    const channel = index + 1;

    // Channel 16 is wired but unused and stays spare in Phase 1. It is drawn
    // as a channel with nothing on it, not as an inactive input: showing it
    // alongside the others as "off" would imply we read it.
    const definition = channel === SPARE_CHANNEL ? undefined : signalOnChannel(channel);
    if (!definition) {
      return { channel, active: null, label: 'Spare', state: 'unknown', word: 'Not used' };
    }

    const reading = latest.signals[definition.id];
    if (!reading) {
      return { channel, active: null, label: definition.label, state: 'unknown', word: NO_VALUE };
    }

    const presented = present(definition.id, reading);
    return {
      channel,
      active: typeof reading.value === 'boolean' ? reading.value : null,
      label: definition.label,
      state: presented.state,
      // The contact's own reading ("Running", "Stopped", "Alarm"), not the
      // state's word: an open equipment contact is normal and still stopped.
      word: presented.text,
    };
  });
}

export default function DigitalInputsGrid({ latest }: DigitalInputsGridProps): JSX.Element {
  const { theme } = useTheme();
  const channels = readChannels(latest);
  const activeCount = channels.filter((entry) => entry.active === true).length;
  const inactiveCount = channels.filter((entry) => entry.active === false).length;

  const activeColor = stateColor('good', theme).color;

  return (
    <Card title={`Digital Input Status (${DIGITAL_CHANNEL_COUNT})`}>
      {/* Four columns at every width. The panel sits in a quarter of the
          page, so a Tailwind breakpoint would widen the grid on a viewport
          that has not widened this column. */}
      <ul className="grid grid-cols-4 gap-1.5">
        {channels.map((entry) => (
          <li
            key={entry.channel}
            data-testid={`channel-${entry.channel}`}
            data-state={entry.state}
            title={`${entry.label}: ${entry.word}`}
            className="surface-panel border-edge flex flex-col items-center gap-0.5 rounded-lg border px-1 py-1"
          >
            <span
              aria-hidden
              className="h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor:
                  entry.active === true ? activeColor : 'var(--color-edge)',
              }}
            />
            <span className="text-muted text-[10px] leading-none">DI-{entry.channel}</span>
            <span className="sr-only">
              {entry.label}: {entry.word}
            </span>
          </li>
        ))}
      </ul>

      <p className="text-muted mt-2 flex items-center gap-4 text-xs">
        <span className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: activeColor }}
          />
          Active ({activeCount})
        </span>
        <span className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: 'var(--color-edge)' }}
          />
          Inactive ({inactiveCount})
        </span>
      </p>
    </Card>
  );
}
