/** Ropes tied as if by hand, for tests. */
import { inject } from 'vitest';
import type { Vec3 } from '../model/geometry.ts';
import type { StrandChoice } from '../model/startingTie.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { cross, length, subtract } from '../shapes/vector.ts';
import { pathLength, type RopeLine } from '../solver/layRopes.ts';
import { looseRope } from '../solver/looseRopes.ts';
import { routeLength } from '../solver/route.ts';
import { cylinder, type Place, wrap } from './knotRoutes.ts';
import { createTying, type Tying } from './tying.ts';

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

/** The starting ropes, single or doubled as chosen for this run. */
export const startTying = (thickness: number): Tying =>
  createTying(cylinder, thickness, () => {}, [], strands);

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
