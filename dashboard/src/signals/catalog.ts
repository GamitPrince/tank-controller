/**
 * Every Phase 1 signal the device sends, from `interfaces/signals-v1.yaml`.
 *
 * ADR-0004 decision 9 makes that YAML file the single definition, so this is a
 * transcription of it and nothing else: no signal is added, renamed or dropped
 * here. `src/signals/__tests__/catalog.test.ts` reads the YAML and fails if the
 * two drift apart, so a signal-list change cannot slip past the dashboard.
 *
 * A screen must not imply a signal we do not monitor (AGENTS.md section 5), so
 * the display name of each entry says what the plant actually gives us: the two
 * 4-20 mA inputs report loop current, not a level in engineering units.
 */

/** The `class` field of the signal list. */
export type SignalClass =
  'measurement' | 'safety_chain' | 'alarm' | 'equipment_status' | 'health';

/** How a tile renders the value. Booleans read as words, numbers as a figure. */
export type ValueKind = 'number' | 'boolean';

/** The groups the main screen lays out, in display order. */
export type SignalGroup = 'level' | 'temperature' | 'alarm' | 'equipment' | 'health';

export interface SignalSpec {
  id: number;
  /** The snake_case name the signal list and the API use. */
  name: string;
  /** What the operator reads on the tile. */
  label: string;
  /** Engineering unit after `scale` is applied; empty for a boolean. */
  unit: string;
  /** Multiply the transmitted integer by this to get the unit. */
  scale: number;
  /** Decimals to show, chosen from the scale. */
  decimals: number;
  signalClass: SignalClass;
  group: SignalGroup;
  kind: ValueKind;
  /** For a boolean: the words for true and false, in that order. */
  words?: readonly [string, string];
  /** Inclusive measuring range, where the signal list gives one. */
  validRange?: readonly [number, number];
}

/**
 * A normally-closed contact reads as its alarm when the device is de-energised
 * or the wire breaks, so `true` is the alarm and is never the healthy word
 * (AGENTS.md section 5). A normally-open equipment contact reads `false` as
 * "not running".
 */
const ALARM_WORDS: readonly [string, string] = ['Alarm', 'Normal'];
const RUNNING_WORDS: readonly [string, string] = ['Running', 'Stopped'];
const OPEN_WORDS: readonly [string, string] = ['Open', 'Closed'];
const ON_WORDS: readonly [string, string] = ['On', 'Off'];
const TRIPPED_WORDS: readonly [string, string] = ['Tripped', 'Normal'];
const YES_NO_WORDS: readonly [string, string] = ['Yes', 'No'];

const LOOP_CURRENT_RANGE: readonly [number, number] = [4.0, 20.0];
const PRODUCT_TEMP_RANGE: readonly [number, number] = [0.0, 200.0];
const PERCENT_RANGE: readonly [number, number] = [0.0, 100.0];
const UPTIME_RANGE: readonly [number, number] = [0, Number.MAX_SAFE_INTEGER];

function measurement(
  id: number,
  name: string,
  label: string,
  unit: string,
  scale: number,
  decimals: number,
  group: SignalGroup,
  validRange: readonly [number, number],
): SignalSpec {
  return {
    id,
    name,
    label,
    unit,
    scale,
    decimals,
    signalClass: 'measurement',
    group,
    kind: 'number',
    validRange,
  };
}

function contact(
  id: number,
  name: string,
  label: string,
  signalClass: SignalClass,
  group: SignalGroup,
  words: readonly [string, string],
): SignalSpec {
  return {
    id,
    name,
    label,
    unit: '',
    scale: 1,
    decimals: 0,
    signalClass,
    group,
    kind: 'boolean',
    words,
  };
}

/** The signal list in display order: levels, temperatures, alarms, equipment, health. */
export const SIGNALS: readonly SignalSpec[] = [
  // Analogue 4-20 mA on the AD4111, two of four channels used.
  measurement(
    1001,
    'level_radar_loop_current',
    'Radar level',
    'mA',
    0.001,
    2,
    'level',
    LOOP_CURRENT_RANGE,
  ),
  measurement(
    1002,
    'level_pressure_loop_current',
    'Pressure level',
    'mA',
    0.001,
    2,
    'level',
    LOOP_CURRENT_RANGE,
  ),

  // Six 3-wire PT100s, two per level, mounted 180 degrees apart.
  measurement(
    2001,
    'temp_product_upper_a',
    'Upper A (0°)',
    '°C',
    0.01,
    1,
    'temperature',
    PRODUCT_TEMP_RANGE,
  ),
  measurement(
    2002,
    'temp_product_upper_b',
    'Upper B (180°)',
    '°C',
    0.01,
    1,
    'temperature',
    PRODUCT_TEMP_RANGE,
  ),
  measurement(
    2003,
    'temp_product_middle_a',
    'Middle A (0°)',
    '°C',
    0.01,
    1,
    'temperature',
    PRODUCT_TEMP_RANGE,
  ),
  measurement(
    2004,
    'temp_product_middle_b',
    'Middle B (180°)',
    '°C',
    0.01,
    1,
    'temperature',
    PRODUCT_TEMP_RANGE,
  ),
  measurement(
    2005,
    'temp_product_bottom_a',
    'Bottom A (0°)',
    '°C',
    0.01,
    1,
    'temperature',
    PRODUCT_TEMP_RANGE,
  ),
  measurement(
    2006,
    'temp_product_bottom_b',
    'Bottom B (180°)',
    '°C',
    0.01,
    1,
    'temperature',
    PRODUCT_TEMP_RANGE,
  ),

  // Safety-chain switches, read as status only; never written to.
  contact(
    3001,
    'level_switch_high_high',
    'High-high level switch',
    'safety_chain',
    'alarm',
    TRIPPED_WORDS,
  ),
  contact(
    3002,
    'level_switch_low_low',
    'Low-low level switch',
    'safety_chain',
    'alarm',
    TRIPPED_WORDS,
  ),

  // Alarm contacts, normally closed.
  contact(
    3011,
    'alarm_level_pressure_low',
    'Pressure level low',
    'alarm',
    'alarm',
    ALARM_WORDS,
  ),
  contact(
    3012,
    'alarm_level_pressure_high',
    'Pressure level high',
    'alarm',
    'alarm',
    ALARM_WORDS,
  ),
  contact(3013, 'alarm_level_radar_low', 'Radar level low', 'alarm', 'alarm', ALARM_WORDS),
  contact(3014, 'alarm_level_radar_high', 'Radar level high', 'alarm', 'alarm', ALARM_WORDS),
  contact(
    3015,
    'alarm_temp_mixture_low',
    'Mixture temperature low',
    'alarm',
    'alarm',
    ALARM_WORDS,
  ),
  contact(3016, 'alarm_dry_run', 'Dry run', 'alarm', 'alarm', ALARM_WORDS),

  // Equipment status contacts, normally open.
  contact(
    3021,
    'status_inlet_valve',
    'Inlet valve',
    'equipment_status',
    'equipment',
    OPEN_WORDS,
  ),
  contact(
    3022,
    'status_inlet_pump',
    'Inlet pump',
    'equipment_status',
    'equipment',
    RUNNING_WORDS,
  ),
  contact(
    3023,
    'status_outlet_pump',
    'Outlet pump',
    'equipment_status',
    'equipment',
    RUNNING_WORDS,
  ),
  contact(
    3024,
    'status_outlet_valve',
    'Outlet valve',
    'equipment_status',
    'equipment',
    OPEN_WORDS,
  ),
  contact(
    3025,
    'status_mixture_motor',
    'Mixture motor',
    'equipment_status',
    'equipment',
    RUNNING_WORDS,
  ),
  contact(3026, 'status_base_heater', 'Base heater', 'equipment_status', 'equipment', ON_WORDS),
  contact(3027, 'status_main_heater', 'Main heater', 'equipment_status', 'equipment', ON_WORDS),

  // Device health, every 60 s.
  measurement(9001, 'health_uptime', 'Uptime', 's', 1, 0, 'health', UPTIME_RANGE),
  measurement(
    9002,
    'health_log_buffer_used',
    'Log buffer used',
    '%',
    0.1,
    1,
    'health',
    PERCENT_RANGE,
  ),
  contact(9003, 'health_cloud_link_up', 'Cloud link', 'health', 'health', YES_NO_WORDS),
  contact(
    9004,
    'health_clock_sync_warning',
    'Clock sync warning',
    'health',
    'health',
    YES_NO_WORDS,
  ),
];

const BY_ID = new Map(SIGNALS.map((signal) => [signal.id, signal]));

/** The spec for a signal id, or undefined for one this list does not know. */
export function signalById(id: number): SignalSpec | undefined {
  return BY_ID.get(id);
}

/** The signals of one group, in signal-list order. */
export function signalsInGroup(group: SignalGroup): SignalSpec[] {
  return SIGNALS.filter((signal) => signal.group === group);
}

/** The heading each group gets on the main screen. */
export const GROUP_TITLES: Record<SignalGroup, string> = {
  level: 'Level',
  temperature: 'Product temperature',
  alarm: 'Alarms and trips',
  equipment: 'Equipment status',
  health: 'Device health',
};
