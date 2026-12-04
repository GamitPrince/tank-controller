import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { makeAlarmEvent } from '../../test/fixtures';
import { AlarmBanner } from '../AlarmBanner';

describe('AlarmBanner', () => {
  it('says so while the list is loading', () => {
    render(<AlarmBanner standing={[]} loading error={null} />);
    expect(screen.getByTestId('alarm-banner')).toHaveTextContent('Loading alarms');
  });

  it('says there are none when nothing is standing', () => {
    render(<AlarmBanner standing={[]} loading={false} error={null} />);
    const banner = screen.getByTestId('alarm-banner');
    expect(banner).toHaveTextContent('No standing alarms');
    expect(banner.dataset.standing).toBe('0');
  });

  it('lists a standing alarm with its subject, state and limit', () => {
    render(
      <AlarmBanner
        standing={[
          makeAlarmEvent({ id: 9, signal_id: 2001, state: 'high', value: 9120, limit: 9000 }),
        ]}
        loading={false}
        error={null}
      />,
    );
    const row = screen.getByTestId('alarm-9');
    expect(row).toHaveTextContent('Upper A');
    expect(row).toHaveTextContent('Above limit');
    expect(row).toHaveTextContent('9120.00');
    expect(row).toHaveTextContent('limit 9000');
  });

  it('counts the standing alarms', () => {
    render(
      <AlarmBanner
        standing={[makeAlarmEvent({ id: 1 }), makeAlarmEvent({ id: 2, threshold_id: 12 })]}
        loading={false}
        error={null}
      />,
    );
    expect(screen.getByTestId('alarm-banner')).toHaveTextContent('2 standing alarms');
    expect(screen.getByTestId('alarm-banner').dataset.standing).toBe('2');
  });

  it('uses the singular for one', () => {
    render(<AlarmBanner standing={[makeAlarmEvent()]} loading={false} error={null} />);
    expect(screen.getByTestId('alarm-banner')).toHaveTextContent('1 standing alarm');
  });

  it('says these are cloud reports, not the plant trips acting', () => {
    render(<AlarmBanner standing={[makeAlarmEvent()]} loading={false} error={null} />);
    expect(screen.getByTestId('alarm-banner')).toHaveTextContent('Cloud alarm reports');
  });

  it('names the alarm class in words as well as in colour', () => {
    render(
      <AlarmBanner
        standing={[
          makeAlarmEvent({ id: 1, alarm_class: 'critical' }),
          makeAlarmEvent({ id: 2, threshold_id: 12, alarm_class: 'warning' }),
          makeAlarmEvent({ id: 3, threshold_id: 13, alarm_class: 'advisory' }),
        ]}
        loading={false}
        error={null}
      />,
    );
    expect(screen.getByTestId('alarm-1')).toHaveTextContent('Critical');
    expect(screen.getByTestId('alarm-2')).toHaveTextContent('Warning');
    expect(screen.getByTestId('alarm-3')).toHaveTextContent('Advisory');
  });

  it('names a level alarm by the level, not by a signal', () => {
    render(
      <AlarmBanner
        standing={[makeAlarmEvent({ id: 4, measure: 'level_percent' })]}
        loading={false}
        error={null}
      />,
    );
    expect(screen.getByTestId('alarm-4')).toHaveTextContent('Level %');
  });

  it('says why a value could not be judged instead of printing a figure', () => {
    render(
      <AlarmBanner
        standing={[
          makeAlarmEvent({ id: 5, state: 'cannot_evaluate', value: null, reason: 'fault' }),
        ]}
        loading={false}
        error={null}
      />,
    );
    const row = screen.getByTestId('alarm-5');
    expect(row).toHaveTextContent('Cannot evaluate');
    expect(row).toHaveTextContent('sensor fault');
  });

  it('shows who acknowledged an alarm that is still standing', () => {
    render(
      <AlarmBanner
        standing={[
          makeAlarmEvent({
            id: 6,
            acknowledged: {
              subject: 'abc',
              role: 'maintenance',
              at: 1_800_000_500_000,
              note: null,
            },
          }),
        ]}
        loading={false}
        error={null}
      />,
    );
    expect(screen.getByTestId('alarm-6')).toHaveTextContent('Acknowledged by maintenance');
  });

  it('offers no control, because the screen is read-only', () => {
    render(<AlarmBanner standing={[makeAlarmEvent()]} loading={false} error={null} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('says the list is unavailable rather than implying there are no alarms', () => {
    render(<AlarmBanner standing={[]} loading={false} error="network down" />);
    const banner = screen.getByTestId('alarm-banner');
    expect(banner).toHaveTextContent('Alarm list unavailable');
    expect(banner).toHaveTextContent('network down');
    expect(banner).not.toHaveTextContent('No standing alarms');
  });

  it('matches its snapshot with one standing alarm', () => {
    const { container } = render(
      <AlarmBanner standing={[makeAlarmEvent({ id: 7 })]} loading={false} error={null} />,
    );
    expect(container.firstChild).toMatchSnapshot();
  });
});
