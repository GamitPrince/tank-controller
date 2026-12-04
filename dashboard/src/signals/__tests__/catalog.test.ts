/**
 * The catalogue must say exactly what `interfaces/signals-v1.yaml` says.
 *
 * ADR-0004 decision 9 makes that file the single definition of every signal.
 * This test reads it from the repository and fails if the dashboard has drifted
 * from it, so adding, renaming or rescaling a signal cannot leave a screen
 * quietly showing the old meaning, and a screen can never imply a signal we do
 * not monitor (AGENTS.md section 5).
 *
 * The fields are pulled out with a regular expression rather than a YAML
 * parser, which keeps a parser out of the dashboard's dependencies for the sake
 * of one test.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { SIGNALS, signalById, signalsInGroup } from '../catalog';

interface YamlSignal {
  id: number;
  name: string;
  unit: string;
  scale: number;
}

function readSignalList(): YamlSignal[] {
  // Vitest runs with the working directory set to dashboard/, so the signal
  // list is one level up. `import.meta.url` is an http URL under jsdom and
  // cannot be used for this.
  const path = resolve(process.cwd(), '..', 'interfaces', 'signals-v1.yaml');
  const text = readFileSync(path, 'utf8');
  const signals: YamlSignal[] = [];
  const entry = /^ {2}- id: (\d+)$/gm;
  let match = entry.exec(text);
  while (match !== null) {
    const next = entry.exec(text);
    const block = text.slice(match.index, next === null ? text.length : next.index);
    const name = /^ {4}name: (\S+)$/m.exec(block);
    const unit = /^ {4}unit: (\S+)$/m.exec(block);
    const scale = /^ {4}scale: (\S+)/m.exec(block);
    if (name === null || unit === null || scale === null) {
      throw new Error(`signal ${match[1]} in the YAML has no name, unit or scale`);
    }
    signals.push({
      id: Number(match[1]),
      name: name[1],
      unit: unit[1],
      scale: Number(scale[1]),
    });
    match = next;
  }
  return signals;
}

const yamlSignals = readSignalList();

describe('the signal catalogue against interfaces/signals-v1.yaml', () => {
  it('finds the signal list where it is expected', () => {
    expect(yamlSignals.length).toBeGreaterThan(0);
  });

  it('holds exactly the ids the signal list holds', () => {
    const fromYaml = yamlSignals.map((signal) => signal.id).sort((a, b) => a - b);
    const fromCatalog = SIGNALS.map((signal) => signal.id).sort((a, b) => a - b);
    expect(fromCatalog).toEqual(fromYaml);
  });

  it('gives every signal the name and scale the signal list gives it', () => {
    for (const expected of yamlSignals) {
      const signal = signalById(expected.id);
      expect(signal, `signal ${expected.id} is missing from the catalogue`).toBeDefined();
      expect(signal?.name).toBe(expected.name);
      expect(signal?.scale).toBe(expected.scale);
    }
  });

  it('treats every bool signal of the list as a contact with two words', () => {
    for (const expected of yamlSignals) {
      const signal = signalById(expected.id);
      if (expected.unit === 'bool') {
        expect(signal?.kind).toBe('boolean');
        expect(signal?.words).toHaveLength(2);
      } else {
        expect(signal?.kind).toBe('number');
        expect(signal?.unit).not.toBe('');
      }
    }
  });

  it('puts the Phase 1 plant signals in the groups the screen lays out', () => {
    // The counts come from AGENTS.md section 5 and the signal list, not from
    // the catalogue, so a signal moved between groups fails here.
    expect(signalsInGroup('level').map((s) => s.id)).toEqual([1001, 1002]);
    expect(signalsInGroup('temperature').map((s) => s.id)).toEqual([
      2001, 2002, 2003, 2004, 2005, 2006,
    ]);
    expect(signalsInGroup('alarm').map((s) => s.id)).toEqual([
      3001, 3002, 3011, 3012, 3013, 3014, 3015, 3016,
    ]);
    expect(signalsInGroup('equipment').map((s) => s.id)).toEqual([
      3021, 3022, 3023, 3024, 3025, 3026, 3027,
    ]);
    expect(signalsInGroup('health').map((s) => s.id)).toEqual([9001, 9002, 9003, 9004]);
  });

  it('shows all 23 plant signals, which is every Phase 1 signal but device health', () => {
    const plant = SIGNALS.filter((signal) => signal.group !== 'health');
    expect(plant).toHaveLength(23);
  });

  it('keeps the safety and alarm contacts apart from equipment status', () => {
    // Normally closed on safety and alarm channels, normally open on equipment
    // status; the two senses are deliberately not harmonised, so the words
    // must not be either.
    for (const signal of signalsInGroup('alarm')) {
      expect(['safety_chain', 'alarm']).toContain(signal.signalClass);
    }
    for (const signal of signalsInGroup('equipment')) {
      expect(signal.signalClass).toBe('equipment_status');
    }
  });

  it('answers undefined for a signal it does not know', () => {
    expect(signalById(4242)).toBeUndefined();
  });

  it('keeps the product temperature range at 0 to 200 degC on all six channels', () => {
    for (const signal of signalsInGroup('temperature')) {
      expect(signal.validRange).toEqual([0, 200]);
    }
  });
});
