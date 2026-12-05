import { describe, expect, it } from 'vitest';
import {
  DIGITAL_CHANNEL_COUNT,
  SPARE_CHANNEL,
  signalById,
  signalOnChannel,
  signals,
  signalsInGroup,
  temperatureIds,
} from './catalog';

// These counts are the EE's Phase 1 inventory of 20 Nov 2026. A test that
// fails here means the catalogue drifted from interfaces/signals-v1.yaml, not
// that the numbers need updating.
describe('the Phase 1 inventory', () => {
  it('has two 4-20 mA level transmitters and six PT100s', () => {
    const measurements = signalsInGroup('measurement');
    expect(measurements.filter((s) => s.unit === 'mA')).toHaveLength(2);
    expect(measurements.filter((s) => s.unit === 'degC')).toHaveLength(6);
    expect(temperatureIds).toHaveLength(6);
  });

  it('has two safety-chain reads, six alarm contacts and seven equipment contacts', () => {
    expect(signalsInGroup('safety_chain')).toHaveLength(2);
    expect(signalsInGroup('alarm')).toHaveLength(6);
    expect(signalsInGroup('equipment_status')).toHaveLength(7);
  });

  it('uses 15 of the 16 optocoupler channels', () => {
    const used = signals.filter((s) => s.channel !== undefined);
    expect(used).toHaveLength(15);
    expect(new Set(used.map((s) => s.channel)).size).toBe(15);
  });

  // Wiring the over-temperature trip or the emergency stop into channel 16
  // was considered and deliberately not done in Phase 1.
  it('leaves channel 16 spare', () => {
    expect(signalOnChannel(SPARE_CHANNEL)).toBeUndefined();
    expect(DIGITAL_CHANNEL_COUNT).toBe(16);
  });

  it('gives every signal a unique id', () => {
    expect(new Set(signals.map((s) => s.id)).size).toBe(signals.length);
  });

  it('gives every signal a unique name and label', () => {
    expect(new Set(signals.map((s) => s.name)).size).toBe(signals.length);
    expect(new Set(signals.map((s) => s.label)).size).toBe(signals.length);
  });

  // A screen must not imply a signal we do not monitor.
  it('holds no signal this board does not read', () => {
    const absent = ['over_temperature', 'emergency_stop', 'fire', 'gas', 'ambient', 'thermal_oil'];
    for (const name of absent) {
      expect(signals.some((s) => s.name.includes(name))).toBe(false);
    }
  });

  it('keeps the two contact senses apart', () => {
    // A broken wire on an alarm or trip channel has to read as an alarm, so
    // those channels say so; an open equipment contact only means "stopped".
    for (const signal of [...signalsInGroup('alarm'), ...signalsInGroup('safety_chain')]) {
      expect(signal.trueMeans).toContain('broken');
    }
    for (const signal of signalsInGroup('equipment_status')) {
      expect(signal.trueMeans).not.toContain('broken');
    }
  });

  it('bounds every analogue and temperature reading', () => {
    for (const signal of signalsInGroup('measurement')) {
      expect(signal.validRange).toBeDefined();
    }
    const temperature = signalById(temperatureIds[0]);
    expect(temperature?.validRange).toEqual([0, 200]);
  });

  it('looks a signal up by id and by channel', () => {
    expect(signalById(2001)?.name).toBe('temp_product_upper_a');
    expect(signalOnChannel(1)?.name).toBe('level_switch_high_high');
    expect(signalById(9999)).toBeUndefined();
  });
});
