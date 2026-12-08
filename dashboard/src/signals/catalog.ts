// The Phase 1 signal catalogue, transcribed from interfaces/signals-v1.yaml.
//
// interfaces/signals-v1.yaml is the single definition of every signal the
// device sends (ADR-0004 decision 9). This file repeats the parts a screen
// needs — the id, a label, the unit and which group it belongs to — so the
// dashboard names a signal the same way firmware, simulator and backend do.
// catalog.test.ts pins the counts the EE confirmed on 20 Nov 2026.
//
// Phase 1 is read-only monitoring. Nothing here is writable and nothing here
// commands a device.
//
// Signals the site has but this board does not read — the over-temperature
// trip, the emergency stop, fire and gas, ambient temperature — are
// deliberately absent and must not be added: a screen must not imply a signal
// we do not monitor.

export const SignalId = {
  // Analogue, 4-20 mA on the AD4111. Both report loop current: the transducer
  // range is not supplied yet, so the device does not convert to a level.
  LevelRadarLoopCurrent: 1001,
  LevelPressureLoopCurrent: 1002,

  // Six 3-wire PT100s, two per level, mounted 180 degrees apart.
  TempUpperA: 2001,
  TempUpperB: 2002,
  TempMiddleA: 2003,
  TempMiddleB: 2004,
  TempBottomA: 2005,
  TempBottomB: 2006,

  // Safety-chain reads, status only. Normally closed.
  LevelSwitchHighHigh: 3001,
  LevelSwitchLowLow: 3002,

  // Alarm contacts. Normally closed, so a broken wire reads as alarm.
  AlarmLevelPressureLow: 3011,
  AlarmLevelPressureHigh: 3012,
  AlarmLevelRadarLow: 3013,
  AlarmLevelRadarHigh: 3014,
  AlarmTempMixtureLow: 3015,
  AlarmDryRun: 3016,

  // Equipment status. Normally open, so open means "not running".
  StatusInletValve: 3021,
  StatusInletPump: 3022,
  StatusOutletPump: 3023,
  StatusOutletValve: 3024,
  StatusMixtureMotor: 3025,
  StatusBaseHeater: 3026,
  StatusMainHeater: 3027,
} as const;

export type SignalGroup = 'measurement' | 'safety_chain' | 'alarm' | 'equipment_status';

export interface SignalDefinition {
  id: number;
  name: string;
  /** Short label for a screen. */
  label: string;
  group: SignalGroup;
  unit: 'mA' | 'degC' | 'bool';
  /**
   * Multiply the transmitted integer by this to get `unit`, as
   * interfaces/signals-v1.yaml says. The backend serves values as sent.
   */
  scale: number;
  /** The optocoupler channel, for digital signals only. */
  channel?: number;
  /** Valid range for an analogue or temperature reading. */
  validRange?: readonly [number, number];
  /** What a transmitted true stands for, for digital signals only. */
  trueMeans?: string;
}

export const signals: readonly SignalDefinition[] = [
  {
    id: SignalId.LevelRadarLoopCurrent,
    name: 'level_radar_loop_current',
    label: 'Radar level',
    group: 'measurement',
    unit: 'mA', scale: 0.001,
    validRange: [4, 20],
  },
  {
    id: SignalId.LevelPressureLoopCurrent,
    name: 'level_pressure_loop_current',
    label: 'Pressure level',
    group: 'measurement',
    unit: 'mA', scale: 0.001,
    validRange: [4, 20],
  },

  { id: SignalId.TempUpperA, name: 'temp_product_upper_a', label: 'Upper A', group: 'measurement', unit: 'degC', scale: 0.01, validRange: [0, 200] },
  { id: SignalId.TempUpperB, name: 'temp_product_upper_b', label: 'Upper B', group: 'measurement', unit: 'degC', scale: 0.01, validRange: [0, 200] },
  { id: SignalId.TempMiddleA, name: 'temp_product_middle_a', label: 'Middle A', group: 'measurement', unit: 'degC', scale: 0.01, validRange: [0, 200] },
  { id: SignalId.TempMiddleB, name: 'temp_product_middle_b', label: 'Middle B', group: 'measurement', unit: 'degC', scale: 0.01, validRange: [0, 200] },
  { id: SignalId.TempBottomA, name: 'temp_product_bottom_a', label: 'Bottom A', group: 'measurement', unit: 'degC', scale: 0.01, validRange: [0, 200] },
  { id: SignalId.TempBottomB, name: 'temp_product_bottom_b', label: 'Bottom B', group: 'measurement', unit: 'degC', scale: 0.01, validRange: [0, 200] },

  {
    id: SignalId.LevelSwitchHighHigh,
    name: 'level_switch_high_high',
    label: 'High-high level',
    group: 'safety_chain',
    unit: 'bool', scale: 1,
    channel: 1,
    trueMeans: 'high-high level reached, or the circuit is broken',
  },
  {
    id: SignalId.LevelSwitchLowLow,
    name: 'level_switch_low_low',
    label: 'Low-low level',
    group: 'safety_chain',
    unit: 'bool', scale: 1,
    channel: 2,
    trueMeans: 'low-low level reached, or the circuit is broken',
  },

  { id: SignalId.AlarmLevelPressureLow, name: 'alarm_level_pressure_low', label: 'Pressure level low', group: 'alarm', unit: 'bool', scale: 1, channel: 10, trueMeans: 'alarm active, or the circuit is broken' },
  { id: SignalId.AlarmLevelPressureHigh, name: 'alarm_level_pressure_high', label: 'Pressure level high', group: 'alarm', unit: 'bool', scale: 1, channel: 11, trueMeans: 'alarm active, or the circuit is broken' },
  { id: SignalId.AlarmLevelRadarLow, name: 'alarm_level_radar_low', label: 'Radar level low', group: 'alarm', unit: 'bool', scale: 1, channel: 12, trueMeans: 'alarm active, or the circuit is broken' },
  { id: SignalId.AlarmLevelRadarHigh, name: 'alarm_level_radar_high', label: 'Radar level high', group: 'alarm', unit: 'bool', scale: 1, channel: 13, trueMeans: 'alarm active, or the circuit is broken' },
  { id: SignalId.AlarmTempMixtureLow, name: 'alarm_temp_mixture_low', label: 'Mixture temp low', group: 'alarm', unit: 'bool', scale: 1, channel: 14, trueMeans: 'alarm active, or the circuit is broken' },
  { id: SignalId.AlarmDryRun, name: 'alarm_dry_run', label: 'Dry run', group: 'alarm', unit: 'bool', scale: 1, channel: 15, trueMeans: 'alarm active, or the circuit is broken' },

  { id: SignalId.StatusInletValve, name: 'status_inlet_valve', label: 'Inlet valve', group: 'equipment_status', unit: 'bool', scale: 1, channel: 3, trueMeans: 'valve open' },
  { id: SignalId.StatusInletPump, name: 'status_inlet_pump', label: 'Inlet pump', group: 'equipment_status', unit: 'bool', scale: 1, channel: 4, trueMeans: 'pump running' },
  { id: SignalId.StatusOutletPump, name: 'status_outlet_pump', label: 'Outlet pump', group: 'equipment_status', unit: 'bool', scale: 1, channel: 5, trueMeans: 'pump running' },
  { id: SignalId.StatusOutletValve, name: 'status_outlet_valve', label: 'Outlet valve', group: 'equipment_status', unit: 'bool', scale: 1, channel: 6, trueMeans: 'valve open' },
  { id: SignalId.StatusMixtureMotor, name: 'status_mixture_motor', label: 'Mixture motor', group: 'equipment_status', unit: 'bool', scale: 1, channel: 7, trueMeans: 'motor running' },
  { id: SignalId.StatusBaseHeater, name: 'status_base_heater', label: 'Base heater', group: 'equipment_status', unit: 'bool', scale: 1, channel: 8, trueMeans: 'heater on' },
  { id: SignalId.StatusMainHeater, name: 'status_main_heater', label: 'Main heater', group: 'equipment_status', unit: 'bool', scale: 1, channel: 9, trueMeans: 'heater on' },
] as const;

const byId = new Map(signals.map((s) => [s.id, s]));

export function signalById(id: number): SignalDefinition | undefined {
  return byId.get(id);
}

export function signalsInGroup(group: SignalGroup): SignalDefinition[] {
  return signals.filter((s) => s.group === group);
}

/** The six PT100 ids, in the order a screen shows them: upper, middle, bottom. */
export const temperatureIds = [
  SignalId.TempUpperA,
  SignalId.TempUpperB,
  SignalId.TempMiddleA,
  SignalId.TempMiddleB,
  SignalId.TempBottomA,
  SignalId.TempBottomB,
] as const;

/** Channel 16 is wired but unused, and stays spare in Phase 1. */
export const SPARE_CHANNEL = 16;
export const DIGITAL_CHANNEL_COUNT = 16;

/** The signal on an optocoupler channel, or undefined for the spare. */
export function signalOnChannel(channel: number): SignalDefinition | undefined {
  return signals.find((s) => s.channel === channel);
}
