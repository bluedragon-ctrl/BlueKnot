/**
 * Finds the knots in a loose rope, so that they can be locked.
 *
 * The rope makes a loop wherever it crosses itself, and wherever it goes over another rope and comes
 * back under it. Loops that interlock belong to the same knot, and so do those close together. The
 * rope has to hold on to something there, so rope that only lies on top is no knot.
 */
import type { Vec3 } from '../model/geometry.ts';
import type { Network } from '../model/network.ts';
import { type RopeSpec, ropeWidth, type Stretch } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { looseRope } from './looseRopes.ts';
import { lengthBefore } from './places.ts';

/** Loops with crossings this close belong together: in centimetres, and in widths of the rope. */
const NEAR = 6;
const NEAR_WIDTHS = 3;
/** Rope that belongs to a knot beside its outermost crossings, in widths of the rope. */
const BESIDE = 1;

export interface FoundKnot {
  /** Its middle, on the surface of the object. */
  readonly at: Vec3;
  /** How far its crossings are from there, in centimetres. */
  readonly size: number;
  /** All rope that runs through it, in order. */
  readonly stretches: readonly Stretch[];
}

/** One place where the rope crosses something. Its own rope has two of them. */
interface Pass {
  /** Centimetres along the rope. */
  readonly along: number;
  readonly point: Vec3;
}

/** Rope that comes back to where it was. */
interface Loop {
  readonly passes: readonly [Pass, Pass];
  /** Whether it closes over or under itself, or goes around another rope. */
  readonly holds: 'over' | 'under' | 'both';
}

/** A knot on screen that can be locked, or is. */
export interface KnotMark extends FoundKnot {
  /** The lock that holds it. */
  readonly lock?: string;
}

/** All locked knots, and all others that can be locked. */
export function knotMarks(network: Network, part: ShapePart, rope: string): KnotMark[] {
  const { route, pins = [] } = looseRope(network, rope);
  const locks = new Set(pins.flatMap((pin) => pin.lock ?? []));
  const locked = [...locks].map((lock): KnotMark => {
    const own = pins.filter((pin) => pin.lock === lock);
    const points = own.flatMap(({ from, to }) =>
      [route.start, ...route.path].slice(from, to + 1).map((p) => part.toPoint(p)),
    );
    const at = part.toPoint(part.toSurface(average(points)));
    const stretches = own.map(({ from, to }) => ({
      from: lengthBefore(part, route, from),
      to: lengthBefore(part, route, to),
    }));
    return { at, size: Math.max(...points.map((p) => distance(p, at))), stretches, lock };
  });
  const isLocked = ({ stretches }: FoundKnot) =>
    locked.some((l) => shared(stretches, l.stretches) > lengthOfAll(stretches) / 2);
  return [...locked, ...findKnots(network, part, rope).filter((knot) => !isLocked(knot))];
}

const lengthOfAll = (stretches: readonly Stretch[]) =>
  stretches.reduce((sum, { from, to }) => sum + to - from, 0);

/** Rope that belongs to both, in centimetres. */
const shared = (some: readonly Stretch[], others: readonly Stretch[]) =>
  some.reduce(
    (sum, a) =>
      others.reduce(
        (part, b) => part + Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from)),
        sum,
      ),
    0,
  );

export function findKnots(network: Network, part: ShapePart, rope: string): FoundKnot[] {
  const { route, crossings } = looseRope(network, rope);
  const width = ropeWidth(network.ropes.get(rope) as RopeSpec);
  const near = Math.max(NEAR, NEAR_WIDTHS * width);
  const points = [route.start, ...route.path].map((p) => part.toPoint(p));
  const along = points.map((_, i) => lengthBefore(part, route, i));
  const total = along.at(-1) as number;
  const pass = (place: number): Pass => {
    const whole = Math.min(Math.floor(place), points.length - 2);
    const [a, b] = [points[whole] as Vec3, points[whole + 1] as Vec3];
    const [from, to] = [along[whole] as number, along[whole + 1] as number];
    const share = place - whole;
    const mix = (axis: keyof Vec3) => a[axis] + (b[axis] - a[axis]) * share;
    return { along: from + (to - from) * share, point: { x: mix('x'), y: mix('y'), z: mix('z') } };
  };
  /** How far round the object each place is, in turns. */
  const turns = [0];
  [route.start, ...route.path].reduce((a, b) => {
    const by = b.u - a.u;
    turns.push((turns.at(-1) as number) + by - Math.round(by));
    return b;
  });
  const turnsAt = (place: number) => turns[Math.round(place)] ?? (turns.at(-1) as number);

  const met = crossings.filter((c) => !c.idle).sort((a, b) => a.at - b.at);
  const loops: Loop[] = met.flatMap((c, i): Loop[] => {
    if (c.with !== undefined) {
      const holds = c.under ? 'under' : 'over';
      return [{ passes: [pass(c.with), pass(c.at)], holds }];
    }
    const next = met.slice(i + 1).find((o) => o.rope === c.rope);
    if (!next || next.under === c.under) return [];
    // After a whole turn around the object, it only weaves through.
    if (Math.abs(turnsAt(next.at) - turnsAt(c.at)) > 0.5) return [];
    return [{ passes: [pass(c.at), pass(next.at)], holds: 'both' }];
  });

  const isNear = (a: Loop, b: Loop) =>
    a.passes.some((p) => b.passes.some((q) => distance(p.point, q.point) < near));
  const interlocked = joined(
    loops.map((loop) => [loop]),
    interlock,
  ).filter(isHolding);
  return joined(interlocked, isNear).map((group) => {
    const passes = group.flatMap((loop) => loop.passes).sort((a, b) => a.along - b.along);
    const middle = average(passes.map((p) => p.point));
    const size = Math.max(...passes.map((p) => distance(p.point, middle)));
    /** Rope between two crossings belongs to the knot unless it leaves it on the way. */
    const staysIn = (from: number, to: number) =>
      points.every((p, i) => {
        const a = along[i] as number;
        return a <= from || a >= to || distance(p, middle) < size + near / 2;
      });
    const stretches: Stretch[] = [];
    for (const { along: at } of passes) {
      const last = stretches.at(-1);
      const next = {
        from: Math.max(0, at - BESIDE * width),
        to: Math.min(total, at + BESIDE * width),
      };
      if (last && (next.from <= last.to || staysIn(last.to, next.from)))
        stretches[stretches.length - 1] = { from: last.from, to: Math.max(last.to, next.to) };
      else stretches.push(next);
    }
    return { at: part.toPoint(part.toSurface(middle)), size, stretches };
  });
}

/** Whether one of them begins inside the other and ends outside, or where the other ends. */
function interlock({ passes: a }: Loop, { passes: b }: Loop): boolean {
  const [first, second] = a[0].along <= b[0].along ? [a, b] : [b, a];
  return first[1].along >= second[0].along && first[1].along <= second[1].along;
}

/** Joins groups as long as any of their loops belong together. */
function joined(groups: readonly Loop[][], belong: (a: Loop, b: Loop) => boolean): Loop[][] {
  const result: Loop[][] = [];
  for (const group of groups) {
    const others = result.filter((o) => o.some((a) => group.some((b) => belong(a, b))));
    for (const other of others) result.splice(result.indexOf(other), 1);
    result.push([...others.flat(), ...group]);
  }
  return result;
}

/** Whether the rope goes around another one, or passes itself both over and under. */
function isHolding(loops: readonly Loop[]): boolean {
  const has = (holds: Loop['holds']) => loops.some((loop) => loop.holds === holds);
  return has('both') || (has('over') && has('under'));
}

function average(points: readonly Vec3[]): Vec3 {
  const sum = (axis: keyof Vec3) => points.reduce((s, p) => s + p[axis], 0) / points.length;
  return { x: sum('x'), y: sum('y'), z: sum('z') };
}

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}
