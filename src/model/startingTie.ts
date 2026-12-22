import type { Tie } from './tie.ts';

/** The prototype's starting point: two vertical ropes joined by three knots. */
export const startingTie: Tie = {
  format: 'blueknot-tie',
  version: 1,
  shape: { kind: 'cylinder', radius: 15, height: 80 },
  ropes: [
    { id: 'L', strands: 2, thickness: 0.6, length: 200 },
    { id: 'R', strands: 2, thickness: 0.6, length: 200 },
  ],
  steps: [
    {
      id: 's1',
      do: 'place',
      rope: 'L',
      path: [
        { part: 'body', u: 0.9935, v: 0.95 },
        { part: 'body', u: 0.9935, v: 0.05 },
      ],
    },
    {
      id: 's2',
      do: 'place',
      rope: 'R',
      path: [
        { part: 'body', u: 0.0065, v: 0.95 },
        { part: 'body', u: 0.0065, v: 0.05 },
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
  ],
};
