/** Ropes tied as if by hand, for tests. */
import { inject } from 'vitest';
import type { Vec3 } from '../model/geometry.ts';
import type { StrandChoice } from '../model/startingTie.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { cross, length, subtract } from '../shapes/vector.ts';
import { pathLength, type RopeLine } from '../solver/layRopes.ts';
import { looseRope } from '../solver/looseRopes.ts';
import { routeLength } from '../solver/route.ts';
import { calculateHere } from './calculator.ts';
import { howTied } from './knotIdentity.ts';
import { cylinder, type Place, wrap } from './knotRoutes.ts';
import { howRopesAreTied, type TiedStrands } from './strandIdentity.ts';
import { deepest, strandsOnScreen } from './strandLooks.ts';
import { createTying, solveTie, type Tying } from './tying.ts';

export * from './knotRoutes.ts';

declare module 'vitest' {
  interface ProvidedContext {
    strands: StrandChoice;
  }
}

/** Every test that ties by hand runs with single and doubled ropes. See `vite.config.ts`. */
export const strands = inject('strands');
/** Between the centres of the red rope and a blue one lying side by side, in thicknesses. */
export const TOUCHING = (strands.fixed + strands.loose) / 2;

export const loose = (tying: Tying) => looseRope(tying.scene.network, 'P');
export const ropeUsed = (tying: Tying) => routeLength(cylinder, loose(tying).route);
/** Without those that mean nothing. */
export const crossings = (tying: Tying) =>
  loose(tying)
    .crossings.filter((c) => !c.idle)
    .map((c) => `${c.rope} ${c.under ? 'under' : 'over'}`);
/**
 * How the red rope is tied, from the user's choices of over and under, and from where the ropes are.
 * Tightening may add or remove crossings that mean nothing, but these stay the same. The end of the
 * rope must not lie on another rope, as that can slide out from under it.
 */
export const asDrawn = ({ scene }: Tying): TiedStrands => {
  const { own, around } = howTied(scene, cylinder);
  return { own: [own], around };
};
export const asTight = ({ scene }: Tying): TiedStrands => howRopesAreTied(scene, cylinder);
/** Strands may be this deep inside each other once tight, in parts of their thickness. */
export const DEEPEST = 0.1;
export const overlap = ({ scene }: Tying): number => deepest(strandsOnScreen(scene, cylinder));

/** Furthest any point of the first line is from the second one, in centimetres. */
export function gap(from: ArrayLike<number>, to: ArrayLike<number>): number {
  const read = (points: ArrayLike<number>, i: number): Vec3 => ({
    x: points[i] as number,
    y: points[i + 1] as number,
    z: points[i + 2] as number,
  });
  let furthest = 0;
  for (let i = 0; i < from.length; i += 3) {
    const point = read(from, i);
    let nearest = Number.POSITIVE_INFINITY;
    for (let k = 0; k < to.length - 3; k += 3) {
      const start = read(to, k);
      const piece = subtract(read(to, k + 3), start);
      const away = subtract(point, start);
      const size = piece.x ** 2 + piece.y ** 2 + piece.z ** 2;
      const along = (away.x * piece.x + away.y * piece.y + away.z * piece.z) / (size || 1);
      const t = Math.min(Math.max(along, 0), 1);
      const by = { x: piece.x * t, y: piece.y * t, z: piece.z * t };
      nearest = Math.min(nearest, length(subtract(away, by)));
    }
    furthest = Math.max(furthest, nearest);
  }
  return furthest;
}

export const line = (tying: Tying, rope: string) =>
  tying.scene.lines.find((l) => l.rope === rope) as RopeLine;
export const toPoints = ({ points }: RopeLine): Vec3[] =>
  Array.from({ length: points.length / 3 }, (_, i) => ({
    x: points[i * 3] as number,
    y: points[i * 3 + 1] as number,
    z: points[i * 3 + 2] as number,
  }));
export const highest = (tying: Tying) =>
  Math.max(...tying.scene.lines.flatMap(toPoints).map((p) => cylinder.distance(p)));

/** Working out pictures that nobody sees takes longer than tightening, so there are fewer. */
const calculator = calculateHere(cylinder, 200);

/** The starting ropes, single or doubled as chosen for this run. */
export const startTying = (thickness: number): Tying =>
  createTying(cylinder, thickness, () => {}, [], strands, { calculator });

export function tyingWith(thickness: number, places: readonly Place[]): Tying {
  const tying = startTying(thickness);
  wrap(tying, places);
  return tying;
}

/** A rope before those on top were raised over others. */
export const flat = (tying: Tying, rope: string) =>
  tying.scene.flat.find((l) => l.rope === rope) as RopeLine;
export const upper = (line: RopeLine) => {
  const section = line.sections.find((s) => s.from === 'k1');
  if (!section) throw new Error('Section is missing');
  return section;
};
export const sectionPoints = (tying: Tying, rope: string): Vec3[] => {
  const line = flat(tying, rope);
  return toPoints(line).slice(upper(line).first, upper(line).last + 1);
};
/** Rope the upper section has left before it is taut. */
export const spare = (tying: Tying, rope: string) => {
  const line = flat(tying, rope);
  const { first, last, length } = upper(line);
  return length - pathLength(line.points, first, last);
};
/** How far the upper section reaches to the right, in centimetres along the surface. */
export const reach = (tying: Tying, rope: string) =>
  Math.max(...sectionPoints(tying, rope).map((p) => Math.atan2(p.x, p.z) * 15));
export const closest = (a: Vec3[], b: Vec3[]) =>
  Math.min(...a.flatMap((p) => b.map((q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z))));
/** The ropes worked out from the steps alone. They have to be exactly the same as on screen. */
export const replayed = ({ tie }: Tying) =>
  solveTie(tie, cylinder, new Map()).lines.map((l) => l.points);
export const copy = (tying: Tying) => tying.scene.lines.map((l) => l.points.slice());

/**
 * Pieces where a strand of a doubled rope, or the edge of a single one, runs backwards. Both lie
 * half a strand beside the centre line.
 */
export function folds(line: RopeLine, thickness: number): number {
  const centre = toPoints(line);
  let count = 0;
  for (const side of [-0.5, 0.5]) {
    const strand = centre.map((p, i) => {
      const next = centre[Math.min(i + 1, centre.length - 1)] as Vec3;
      const across = cross(cylinder.normal(p), subtract(next, centre[Math.max(i - 1, 0)] as Vec3));
      const by = (side * thickness) / length(across);
      return { x: p.x + across.x * by, y: p.y + across.y * by, z: p.z + across.z * by };
    });
    for (let i = 1; i < centre.length; i++) {
      const own = subtract(strand[i] as Vec3, strand[i - 1] as Vec3);
      const along = subtract(centre[i] as Vec3, centre[i - 1] as Vec3);
      if (own.x * along.x + own.y * along.y + own.z * along.z <= 0) count++;
    }
  }
  return count;
}

/** Sizes between the usual three as well, because hand-tied knots react to small differences. */
export const BEND_SIZES = [ROPE_THICKNESS.min, 0.6, ROPE_THICKNESS.mid, 1.3, ROPE_THICKNESS.max];
