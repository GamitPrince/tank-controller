import Card from './Card';
import StatusIndicator from './StatusIndicator';
import { DIGITAL_CHANNEL_COUNT, SPARE_CHANNEL, signalOnChannel } from '@/signals/catalog';
import { NO_VALUE, present } from '@/signals/present';
import type { LatestResponse } from '@/api/types';
import type { SignalState } from '@/theme/colors';

interface DigitalInputsGridProps {
  latest: LatestResponse;
}

interface ChannelView {
  channel: number;
  label: string;
  state: SignalState;
  word: string;
  text: string;
}

/**
 * Channel 16 is wired but unused and stays spare in Phase 1. It is shown as
 * spare rather than hidden, so the screen matches the terminal strip an
 * electrician sees, and it is never shown as healthy.
 */
function spareChannel(channel: number): ChannelView {
  return { channel, label: 'Spare', state: 'unknown', word: 'Not used', text: NO_VALUE };
}

function viewForChannel(channel: number, latest: LatestResponse): ChannelView {
  if (channel === SPARE_CHANNEL) return spareChannel(channel);

  const definition = signalOnChannel(channel);
  if (!definition) return spareChannel(channel);

  const reading = latest.signals[definition.id];
  if (!reading) {
    return { channel, label: definition.label, state: 'unknown', word: 'No data', text: NO_VALUE };
  }

  const shown = present(definition.id, reading);
  return {
    channel,
    label: definition.label,
    state: shown.state,
    word: shown.word,
    text: shown.text,
  };
}

/**
 * All sixteen optocoupler channels, in channel order.
 *
 * The two contact senses are deliberately not harmonised: on the safety and
 * alarm channels a broken wire reads as an alarm, and on the equipment
 * channels an open contact simply means the equipment is not running. The
 * word beside each channel comes from that channel's own sense.
 */
export default function DigitalInputsGrid({ latest }: DigitalInputsGridProps): JSX.Element {
  const channels = Array.from({ length: DIGITAL_CHANNEL_COUNT }, (_, index) =>
    viewForChannel(index + 1, latest),
  );

  return (
    <Card title="Digital inputs">
      <ul className="grid grid-cols-1 gap-sm sm:grid-cols-2 lg:grid-cols-4">
        {channels.map((channel) => (
          <li
            key={channel.channel}
            data-testid={`channel-${channel.channel}`}
            data-state={channel.state}
            className="border-edge flex items-center gap-sm rounded border p-sm"
          >
            <StatusIndicator state={channel.state} label={channel.word} size="sm" />
            <span className="text-ink w-8 flex-shrink-0 text-xs font-mono opacity-70">
              D{channel.channel}
            </span>
            <span className="text-ink flex-1 truncate text-sm" title={channel.label}>
              {channel.label}
            </span>
            <span className="text-value flex-shrink-0 text-xs font-semibold">{channel.text}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
