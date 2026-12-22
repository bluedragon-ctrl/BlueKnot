import type { Tie } from './tie.ts';

const RADIUS = 15;

/**
 * The prototype's starting point: two vertical ropes joined by three knots, and a third rope
 * with a loose end to wrap around the object.
 * `thickness` is the diameter of one strand, in centimetres.
 */
export function createStartingTie(thickness = 0.6): Tie {
  // Each doubled rope is two strands wide, so its centre lies one strand from the middle.
  const beside = thickness / (2 * Math.PI * RADIUS);
  return {
    format: 'blueknot-tie',
    version: 1,
    shape: { kind: 'cylinder', radius: RADIUS, height: 80 },
    ropes: [
      { id: 'L', strands: 2, thickness, length: 200 },
      { id: 'R', strands: 2, thickness, length: 200 },
      { id: 'P', strands: 2, thickness, length: 600 },
    ],
    steps: [
      {
        id: 's1',
        do: 'place',
        rope: 'L',
        path: [
          { part: 'body', u: 1 - beside, v: 0.95 },
          { part: 'body', u: 1 - beside, v: 0.05 },
        ],
      },
      {
        id: 's2',
        do: 'place',
        rope: 'R',
        path: [
          { part: 'body', u: beside, v: 0.95 },
          { part: 'body', u: beside, v: 0.05 },
        ],
      },
      { id: 's3', do: 'knot', node: 'k1', ropes: ['L', 'R'], at: { part: 'body', u: 0, v: 0.75 } },
      {
        id: 's4',
        do: 'knot',
        node: 'k2',
        ropes: ['L', 'R'],
        at: { part: 'body', u: 0, v: 0.5 },
        slack: 4,
      },
      {
        id: 's5',
        do: 'knot',
        node: 'k3',
        ropes: ['L', 'R'],
        at: { part: 'body', u: 0, v: 0.25 },
        slack: 4,
      },
      {
        id: 's6',
        do: 'place',
        rope: 'P',
        path: [
          { part: 'body', u: 0.1, v: 0.94 },
          { part: 'body', u: 0.1, v: 0.84 },
        ],
        loose: true,
      },
    ],
  };
}

export const startingTie = createStartingTie();
