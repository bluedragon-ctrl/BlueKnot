/** Tightens a loose rope as strands in space, and knows when to stop. */
import type { Network } from '../model/network.ts';
import type { ShapePart } from '../shapes/shape.ts';
import type { RopeLine } from './layRopes.ts';
import { type Lifted, type Lowered, liftRopes, lowerRopes, type StrandState } from './lift3d.ts';
import { Ropes, type StrandInput } from './ropes3d.ts';

/** Furthest a point moves in one round, in centimetres. */
const FURTHEST = 0.4;
/** Rope that comes out of a strand in one round, in centimetres. More slows the rope down. */
const MOST_OUT = 0.2;
/** Rope is tight when less than this comes out, in centimetres and all strands together... */
const TIGHT_GAIN = 0.25;
/** ...in this many rounds, several times in a row. */
const TIGHT_ROUNDS = 50;
const TIGHT_TIMES = 3;
/** Loosening stuck rope helped when more than this came out of each strand, in centimetres. */
const STUCK = 0.5;
/** Some thin knots go on closing very slowly. They count as tight after this many rounds. */
export const MOST_ROUNDS = 5000;

export interface PullState {
  /** Rounds since the rope was taken. As many give exactly the same result again. */
  readonly rounds: number;
  /** Rope taken out of each strand, in centimetres. */
  readonly amount: number;
  /** Nothing more comes out. */
  readonly tight: boolean;
  /** Laid rope has found room for its thickness. Before that, the ropes are not a result. */
  readonly ready: boolean;
}

/** When to stop pulling. The rope stops by itself once it is tight. */
export interface PullUntil {
  readonly amount?: number | undefined;
  readonly rounds?: number | undefined;
}

export interface Pull3D {
  readonly state: PullState;
  /** Where the strands are now, in the order they were given. */
  strands(): StrandState[];
  /** Works until the rope is as wished, tight, or `isEnough` says so after a round. */
  pull(until: PullUntil, isEnough?: () => boolean): void;
}

/**
 * Pulls the loose strands as short as they can get, with both ends fixed. The result after some
 * rounds does not depend on how the work was divided.
 */
export function createPull3D(strands: readonly StrandInput[], part: ShapePart | undefined): Pull3D {
  const ropes = new Ropes(strands, part);
  const loose = strands.filter((s) => !s.fixed && s.limit === undefined).length;
  let rounds = 0;
  let start = ropes.length;
  let length = start;
  let furthest = FURTHEST / 4;
  let checked = start;
  let checks = 0;
  let calm = 0;
  let loosened = Number.POSITIVE_INFINITY;
  let tight = false;
  let ready = ropes.grown;

  const work = () => {
    ropes.round(ready ? furthest : FURTHEST);
    rounds++;
    const before = length;
    length = ropes.length;
    if (!ready) {
      ready = ropes.grown;
      start = checked = length;
      return;
    }
    const out = (before - length) / loose;
    // Loose rope would jump otherwise, and a short press take out far too much.
    furthest = out > MOST_OUT ? furthest * 0.7 : Math.min(FURTHEST, furthest * 1.15);
    if (++checks % TIGHT_ROUNDS === 0) {
      calm = checked - length < TIGHT_GAIN ? calm + 1 : 0;
      checked = length;
      if (calm >= TIGHT_TIMES) {
        // Ropes can get stuck before they are tight, so they are loosened until that changes little.
        tight = loosened - length < STUCK * loose;
        loosened = length;
        calm = 0;
        ropes.loosen();
      }
      if (checks >= MOST_ROUNDS) tight = true;
    }
  };
  const amount = () => (ready ? Math.max(0, start - length) / loose : 0);

  return {
    get state() {
      return { rounds, amount: amount(), tight, ready };
    },
    strands: () => strands.map((_, i) => ({ points: ropes.points(i), stays: ropes.staying(i) })),
    pull(until, isEnough = () => false) {
      const { amount: wished = Number.POSITIVE_INFINITY, rounds: most } = until;
      const isDone = () => (most === undefined ? ready && amount() >= wished : rounds >= most);
      while (!tight && !isDone()) {
        work();
        if (isEnough()) return;
      }
    },
  };
}

export interface Tighten3DInput {
  readonly network: Network;
  readonly part: ShapePart;
  readonly rope: string;
  readonly others: readonly RopeLine[];
}

/** Repeats a finished tightening. */
export function tighten3D(input: Tighten3DInput, until: PullUntil): Lowered {
  const lifted = liftRopes(input);
  const pull = createPull3D(lifted.strands, input.part);
  pull.pull(until);
  return lowerRopes(input, lifted, pull.strands(), true);
}

export { type Lifted, type Lowered, liftRopes, lowerRopes, type StrandState };
