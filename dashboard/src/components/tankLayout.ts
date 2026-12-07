// Where each sensor sits around the tank mimic.
//
// Kept apart from the component that draws it so a position is a data edit.
// Every entry names a signal the Phase 1 board actually reads (S-032, S-034,
// P1-05): nothing here stands for a signal we do not monitor.

import { SignalId } from '@/signals/catalog';

/** Which mark the connector ends in. Colour follows the kind of sensor. */
export type MarkerKind = 'temperature' | 'switch' | 'transmitter';

export interface SensorPlacement {
  signalId: number;
  /** The tag as the plant knows it. */
  name: string;
  /** Wiring detail shown under the name, before the signal id. */
  meta: readonly string[];
  side: 'left' | 'right';
  /** Vertical centre of the card, as a percentage of the frame. */
  cardY: number;
  /** Where the connector meets the vessel, as a percentage of the frame. */
  anchorY: number;
  marker: MarkerKind;
}

export const markerColors: Record<MarkerKind, string> = {
  // Purple and orange are the reference's own marker colours. They mark the
  // kind of sensor, never its condition: the state lives in the card's dot.
  temperature: '#8b7cb8',
  switch: '#d08a3e',
  transmitter: '#4e8f6d',
};

export const sensorPlacements: readonly SensorPlacement[] = [
  {
    signalId: SignalId.LevelSwitchHighHigh,
    name: 'LSHH (DI-1)',
    meta: [],
    side: 'left',
    cardY: 10,
    anchorY: 17,
    marker: 'switch',
  },
  {
    signalId: SignalId.TempUpperA,
    name: 'TE Upper A',
    meta: ['CS-1'],
    side: 'left',
    cardY: 31,
    anchorY: 32,
    marker: 'temperature',
  },
  {
    signalId: SignalId.TempMiddleA,
    name: 'TE Middle A',
    meta: ['CS-3'],
    side: 'left',
    cardY: 53,
    anchorY: 53,
    marker: 'temperature',
  },
  {
    signalId: SignalId.TempBottomA,
    name: 'TE Bottom A',
    meta: ['CS-5'],
    side: 'left',
    cardY: 75,
    anchorY: 74,
    marker: 'temperature',
  },
  {
    signalId: SignalId.LevelSwitchLowLow,
    name: 'LSLL (DI-2)',
    meta: [],
    side: 'left',
    cardY: 93,
    anchorY: 88,
    marker: 'switch',
  },

  {
    signalId: SignalId.LevelRadarLoopCurrent,
    name: 'LT-01 (Radar)',
    meta: ['AD4111', 'CH1'],
    side: 'right',
    cardY: 9,
    anchorY: 15,
    marker: 'transmitter',
  },
  {
    signalId: SignalId.TempUpperB,
    name: 'TE Upper B',
    meta: ['CS-2'],
    side: 'right',
    cardY: 31,
    anchorY: 32,
    marker: 'temperature',
  },
  {
    signalId: SignalId.TempMiddleB,
    name: 'TE Middle B',
    meta: ['CS-4'],
    side: 'right',
    cardY: 53,
    anchorY: 53,
    marker: 'temperature',
  },
  {
    signalId: SignalId.TempBottomB,
    name: 'TE Bottom B',
    meta: ['CS-6'],
    side: 'right',
    cardY: 75,
    anchorY: 74,
    marker: 'temperature',
  },
  {
    signalId: SignalId.LevelPressureLoopCurrent,
    name: 'LT-02 (Pressure)',
    meta: ['AD4111', 'CH2'],
    side: 'right',
    cardY: 94,
    anchorY: 89,
    marker: 'transmitter',
  },
] as const;

/** Frame geometry, in percentages, shared by the cards and the connectors. */
export const frame = {
  cardWidth: 26,
  vesselLeft: 39,
  vesselRight: 61,
  /** How far the connector runs straight out of the card before it turns. */
  elbow: 6,
} as const;

/** The connector from a card to its mark, in the frame's own percentages. */
export function connectorPath(placement: SensorPlacement): string {
  const onLeft = placement.side === 'left';
  const cardEdge = onLeft ? frame.cardWidth : 100 - frame.cardWidth;
  const bend = onLeft ? cardEdge + frame.elbow : cardEdge - frame.elbow;
  const anchorX = onLeft ? frame.vesselLeft : frame.vesselRight;

  return `M${cardEdge},${placement.cardY} L${bend},${placement.cardY} L${anchorX},${placement.anchorY}`;
}
