/**
 * Says how strands in space are tied, only from where they are. Nothing about over and under is
 * stored. For tests and tools.
 */

import type { Vec3 } from '../model/geometry.ts';
import type { ShapePart } from '../shapes/shape.ts';
import type { StrandInput } from '../solver/ropes3d.ts';
import { BACK, OBJECT, tiedBy, type Visit } from './knotIdentity.ts';
import type { Scene } from './tying.ts';

/** The rope being tied, not one that is there already. */
export const isRed = ({ fixed, limit }: StrandInput) => !fixed && limit === undefined;

export interface TiedStrands {
  /** The knot value of each red strand on its own: 3 for an overhand knot, 5 for a figure-eight. */
  readonly own: readonly number[];
  /** How all red strands hold on to each other, the blue ones and the object. For comparing. */
  readonly around: string;
}

export const isSame = (a: TiedStrands, b: TiedStrands) =>
  a.around === b.around && a.own.join() === b.own.join();

/** Blue ropes that can move are cut at their knots, so they are put together again. Knots are left out. */
function joined(strands: readonly StrandInput[]): StrandInput[] {
  const whole = new Map<string, StrandInput>();
  for (const strand of strands) {
    if (strand.name.startsWith('k')) continue;
    const name = strand.name.split('.')[0] as string;
    const before = whole.get(name);
    const points = before
      ? [...Array.from(before.points), ...Array.from(strand.points).slice(3)]
      : strand.points;
    whole.set(name, { ...strand, name, points });
  }
  return [...whole.values()];
}

export function howStrandsAreTied(all: readonly StrandInput[], part: ShapePart): TiedStrands {
  const strands = joined(all);
  const visits = visitsOf(strands, part);
  const loose = strands.filter(isRed).map((s) => s.name);
  const others = strands.filter((s) => !isRed(s)).map((s) => s.name);
  return {
    own: loose.map((name) => {
      const only = visits.filter((v) => v.rope === name && v.other === name);
      return tiedBy(only, [name], []).own;
    }),
    around: tiedBy(visits, loose, others).around,
  };
}

/** The same for the ropes on screen, from their centre lines. */
export function howRopesAreTied({ flat }: Scene, part: ShapePart): TiedStrands {
  const lines = flat.map(({ rope, points, along }) => ({
    name: rope,
    points,
    thickness: 1,
    fixed: !along,
  }));
  return howStrandsAreTied(lines, part);
}

/** Where the knot is: between the places where red strands cross each other, or blue ones if not. */
export function middleOf(all: readonly StrandInput[], part: ShapePart): Vec3 {
  const strands = joined(all);
  const red = strands.filter(isRed);
  const visits = visitsOf(strands, part).filter((v) => red.some((s) => s.name === v.rope));
  const own = visits.filter((v) => v.other === v.rope);
  const chosen = own.length > 0 ? own : visits.filter((v) => v.other !== OBJECT);
  const total = [0, 0, 0];
  for (const { rope, at } of chosen) {
    const { points } = red.find((s) => s.name === rope) as StrandInput;
    for (let axis = 0; axis < 3; axis++) {
      total[axis] =
        (total[axis] as number) + (points[Math.floor(at) * 3 + axis] as number) / chosen.length;
    }
  }
  return { x: total[0] as number, y: total[1] as number, z: total[2] as number };
}

/** Every crossing seen from outside, square to the surface. The strand further out is on top. */
function visitsOf(strands: readonly StrandInput[], part: ShapePart): Visit[] {
  const visits: Visit[] = [];
  let crossing = 0;
  const add = (
    upper: Omit<Visit, 'crossing' | 'under'>,
    lower: Omit<Visit, 'crossing' | 'under'>,
  ) => {
    visits.push({ ...upper, crossing, under: false }, { ...lower, crossing, under: true });
    crossing++;
  };
  const maps = strands.map(({ points }) =>
    Array.from({ length: points.length / 3 }, (_, i) => {
      const point = {
        x: points[i * 3] as number,
        y: points[i * 3 + 1] as number,
        z: points[i * 3 + 2] as number,
      };
      return { ...part.toMap(point), height: part.distance(point) };
    }),
  );
  type Place = (typeof maps)[number][number];
  const fromTo = (a: Place, b: Place) => {
    const across = b.across - a.across;
    return { across: across - Math.round(across), up: b.up - a.up };
  };
  strands.forEach((strand, k) => {
    const rope = strand.name;
    const mine = maps[k] as Place[];
    for (let i = 0; i < mine.length - 1; i++) {
      const a = mine[i] as Place;
      const a2 = mine[i + 1] as Place;
      const step = fromTo(a, a2);
      const toBack = BACK - a.across;
      if (toBack * (toBack - step.across) < 0) {
        const at = i + toBack / step.across;
        const sign = step.across > 0 ? 1 : -1;
        const up = a.up + (step.up * toBack) / step.across;
        add({ rope: OBJECT, at: up, other: rope, sign }, { rope, at, other: OBJECT, sign });
      }
      strands.forEach((other, m) => {
        if (m > k) return;
        const theirs = maps[m] as Place[];
        const count = m === k ? i - 1 : theirs.length - 1;
        for (let j = 0; j < count; j++) {
          const b = theirs[j] as Place;
          if (Math.abs(b.up - a.up) > 0.05) continue;
          const b2 = theirs[j + 1] as Place;
          const start = fromTo(a, b);
          const theirStep = fromTo(b, b2);
          const area = step.across * theirStep.up - step.up * theirStep.across;
          // Pieces of a perfectly straight rope lie in one line. Rounding must not make them cross.
          const size =
            Math.hypot(step.across, step.up) * Math.hypot(theirStep.across, theirStep.up);
          if (Math.abs(area) < 1e-9 * size) continue;
          const s = (start.across * theirStep.up - start.up * theirStep.across) / area;
          const t = (start.across * step.up - start.up * step.across) / area;
          if (!(s >= 0 && s < 1 && t >= 0 && t < 1)) continue;
          const height = a.height + (a2.height - a.height) * s;
          const under = height < b.height + (b2.height - b.height) * t;
          const sign = area > 0 === under ? 1 : -1;
          const own = { rope, at: i + s, other: other.name, sign };
          const its = { rope: other.name, at: j + t, other: rope, sign };
          if (under) add(its, own);
          else add(own, its);
        }
      });
    }
  });
  return visits.sort((a, b) => a.at - b.at);
}
