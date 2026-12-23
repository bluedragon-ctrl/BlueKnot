/** Ropes tied as if by hand, for tests. */
import { inject } from 'vitest';
import type { SurfacePosition, Vec3 } from '../model/geometry.ts';
import type { StrandChoice } from '../model/startingTie.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { createCylinder } from '../shapes/cylinder.ts';
import { cross, length, subtract } from '../shapes/vector.ts';
import { pathLength, type RopeLine } from '../solver/layRopes.ts';
import { looseRope } from '../solver/looseRopes.ts';
import { distanceBetween, routeLength } from '../solver/route.ts';
import { createTying, type Grip, type TightenState, type Tying } from './tying.ts';

declare module 'vitest' {
  interface ProvidedContext {
    strands: StrandChoice;
  }
}

/** Every test that ties by hand runs with single and doubled ropes. See `vite.config.ts`. */
export const strands = inject('strands');
/** Between the centres of the red rope and a blue one lying side by side, in thicknesses. */
export const TOUCHING = (strands.fixed + strands.loose) / 2;

export const cylinder = createCylinder(15, 80);
const end: Grip = { kind: 'end', rope: 'P' };
export const at = (u: number, v: number): SurfacePosition => ({
  part: 'body',
  u: u - Math.floor(u),
  v,
});

/** Turns, height, and whether the rope goes under what it meets on the way there. */
type Place = readonly [u: number, v: number, under?: boolean];

export const START: Place = [0.1, 0.84];
export const WRAP: Place[] = [START, [-0.9, 0.7], [-1.9, 0.66], [-2.4, 0.4]];
export const HOOK: Place[] = [
  START,
  [0.1, 0.65],
  [-0.12, 0.65],
  [-0.12, 0.57, true],
  [0.15, 0.57, true],
  [0.2, 0.5],
];
export const ON_TOP: Place[] = HOOK.map(([u, v]) => [u, v]);
/** Around both blue ropes, and over its own start. */
export const HITCH: Place[] = [
  ...HOOK.slice(0, 4),
  [0.06, 0.57, true],
  [0.06, 0.75],
  [-0.04, 0.75],
  [-0.2, 0.6],
];
/** An overhand knot beside the blue ropes, and one with them inside, next to their knot. */
export const OVERHAND: Place[] = [
  START,
  [0.2, 0.45],
  [0.4, 0.45],
  [0.4, 0.65],
  [0.07, 0.65],
  [0.07, 0.52],
  [0.28, 0.52, true],
  [0.33, 0.52],
  [0.5, 0.4],
];
export const AROUND_BLUE: Place[] = [
  START,
  [0.09, 0.45],
  [-0.12, 0.45],
  [-0.12, 0.65],
  [0.13, 0.65],
  [0.13, 0.55],
  [-0.05, 0.55, true],
  [-0.16, 0.55],
  [-0.18, 0.4],
];

export function wrap(tying: Tying, places: readonly Place[]) {
  const held = tying.startDrag(end, 1, false);
  let from = places[0] as Place;
  for (const to of places.slice(1)) {
    const steps = Math.ceil(
      distanceBetween(cylinder, at(from[0], from[1]), at(to[0], to[1])) / 0.4,
    );
    const count = steps + Math.ceil(Math.abs(to[0] - from[0]) * 200);
    for (let i = 1; i <= count; i++) {
      const u = from[0] + ((to[0] - from[0]) * i) / count;
      held.moveTo(at(u, from[1] + ((to[1] - from[1]) * i) / count), to[2] ?? false);
    }
    from = to;
  }
  held.finish();
}

/** Holds the button until nothing more comes out, or for a number of pictures. */
export function tighten(tying: Tying, pictures = 5000, each = 0.4): TightenState {
  const tightening = tying.startTightening('P');
  let state = tightening.advance(each);
  for (let i = 1; i < pictures && !state.tight; i++) state = tightening.advance(each);
  tightening.finish();
  return state;
}

export const loose = (tying: Tying) => looseRope(tying.scene.network, 'P');
export const ropeUsed = (tying: Tying) => routeLength(cylinder, loose(tying).route);
export const crossings = (tying: Tying) =>
  loose(tying).crossings.map((c) => `${c.rope} ${c.under ? 'under' : 'over'}`);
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
