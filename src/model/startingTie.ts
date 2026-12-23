import type { Strands, Tie } from './tie.ts';

const RADIUS = 15;

/** Whether the knotted ropes and the loose one are single or doubled. */
export interface StrandChoice {
  readonly fixed: Strands;
  readonly loose: Strands;
}

export const DOUBLED: StrandChoice = { fixed: 2, loose: 2 };

/** All combinations, by name. Tests go through every one. */
export const STRAND_CHOICES: Readonly<Record<string, StrandChoice>> = {
  doubled: DOUBLED,
  single: { fixed: 1, loose: 1 },
  'single-blue': { fixed: 1, loose: 2 },
  'single-red': { fixed: 2, loose: 1 },
};

/**
 * The prototype's starting point: two vertical ropes joined by three knots, and a third rope
 * with a loose end to wrap around the object.
 * `thickness` is the diameter of one strand, in centimetres.
 */
export function createStartingTie(thickness = 0.6, { fixed, loose } = DOUBLED): Tie {
  // The knotted ropes touch, so the centre of each lies half its width from the middle.
  const beside = (fixed * thickness) / 2 / (2 * Math.PI * RADIUS);
  return {
    format: 'blueknot-tie',
    version: 1,
    shape: { kind: 'cylinder', radius: RADIUS, height: 80 },
    ropes: [
      { id: 'L', strands: fixed, thickness, length: 200 },
      { id: 'R', strands: fixed, thickness, length: 200 },
      { id: 'P', strands: loose, thickness, length: 600 },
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

/** The choice a tie was started with. */
export function strandChoice({ ropes }: Tie): StrandChoice {
  const strandsOf = (id: string) => ropes.find((rope) => rope.id === id)?.strands ?? 2;
  return { fixed: strandsOf('L'), loose: strandsOf('P') };
}

export const startingTie = createStartingTie();
