/** Routes for tying knots with the red rope, and the hands that follow them. For tests and tools. */
import type { SurfacePosition } from '../model/geometry.ts';
import { createCylinder } from '../shapes/cylinder.ts';
import { distanceBetween } from '../solver/route.ts';
import type { Grip, TightenState, Tying } from './tying.ts';

export const cylinder = createCylinder(15, 80);
const end: Grip = { kind: 'end', rope: 'P' };
export const at = (u: number, v: number): SurfacePosition => ({
  part: 'body',
  u: u - Math.floor(u),
  v,
});

/** Turns, height, and whether the rope goes under what it meets on the way there. */
export type Place = readonly [u: number, v: number, under?: boolean];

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
/** An overhand knot beside the blue ropes. */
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
/**
 * A loop around the blue ropes, next to their knot. Drawn as an overhand knot, but the rope cuts the
 * last corner, so it crosses itself only once. See `OVERHAND_BLUE` for the real one.
 */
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

/** The hand is this far ahead of the rope that stays where it is laid, in centimetres. */
const AHEAD = 6.75;
/** Corners of a line are rounded over this length on both sides, in centimetres. */
const ROUNDING = 3;

/**
 * Lays the rope along a line. The rope follows the hand at a distance and cuts corners, so the hand
 * runs ahead of it, straight on from where the rope is.
 */
export function wrapAlong(tying: Tying, line: readonly Place[]) {
  const { radius, height } = cylinder;
  const around = 2 * Math.PI * radius;
  const corners = line.map(([u, v, under = false]) => ({ x: u * around, y: v * height, under }));
  type Corner = (typeof corners)[number];
  const towards = (a: Corner, b: Corner, distance: number) => {
    const t = distance / Math.hypot(b.x - a.x, b.y - a.y);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };
  const smooth: Corner[] = [corners[0] as Corner];
  const lineTo = (x: number, y: number, under: boolean) => {
    const from = smooth.at(-1) as Corner;
    const count = Math.ceil(Math.hypot(x - from.x, y - from.y) / 0.4);
    for (let i = 1; i <= count; i++) {
      const t = i / count;
      smooth.push({ x: from.x + (x - from.x) * t, y: from.y + (y - from.y) * t, under });
    }
  };
  corners.slice(1).forEach((corner, i) => {
    const before = corners[i] as Corner;
    const after = corners[i + 2];
    if (!after) {
      lineTo(corner.x, corner.y, corner.under);
      return;
    }
    const room = (other: Corner) =>
      Math.min(ROUNDING, Math.hypot(corner.x - other.x, corner.y - other.y) / 2);
    const start = towards(corner, before, room(before));
    const end = towards(corner, after, room(after));
    lineTo(start.x, start.y, corner.under);
    for (let k = 1; k <= 12; k++) {
      const t = k / 12;
      const [a, b, c] = [(1 - t) ** 2, 2 * t * (1 - t), t ** 2];
      const x = a * start.x + b * corner.x + c * end.x;
      const y = a * start.y + b * corner.y + c * end.y;
      smooth.push({ x, y, under: t < 0.5 ? corner.under : after.under });
    }
  });

  const held = tying.startDrag(end, 1, false);
  smooth.forEach((place, i) => {
    const next = smooth[i + 1];
    if (!next || (next.x === place.x && next.y === place.y)) return;
    const hand = towards(place, next, AHEAD);
    let reached = i;
    for (let left = AHEAD; left > 0 && reached < smooth.length - 1; reached++) {
      const [a, b] = [smooth[reached] as Corner, smooth[reached + 1] as Corner];
      left -= Math.hypot(b.x - a.x, b.y - a.y);
    }
    held.moveTo(at(hand.x / around, hand.y / height), (smooth[reached] as Corner).under);
  });
  held.finish();
}

/*
 * Classical knots, as lines for `wrapAlong`. "Under" counts for everything met on the way there.
 */

/** Beside the blue ropes. Over itself, behind, then over and under through the first loop. */
export const FIGURE_EIGHT: Place[] = [
  START,
  [0.4, 0.8],
  [0.4, 0.37],
  [0.26, 0.37],
  [0.26, 0.53],
  [0.5, 0.53],
  [0.5, 0.67],
  [0.16, 0.67, true],
  [0.16, 0.45],
  [0.33, 0.45],
  [0.33, 0.2, true],
];
/** The same with the blue ropes inside the first loop. */
export const FIGURE_EIGHT_BLUE: Place[] = [
  START,
  [0.24, 0.8],
  [0.24, 0.58],
  [-0.09, 0.58, true],
  [-0.09, 0.66],
  [0.33, 0.66],
  [0.33, 0.75],
  [0.13, 0.75, true],
  [0.13, 0.62],
  [0.13, 0.4, true],
];
/** An overhand knot with the blue ropes inside. */
export const OVERHAND_BLUE: Place[] = [
  START,
  [0.24, 0.8],
  [0.24, 0.57],
  [-0.09, 0.57, true],
  [-0.09, 0.69],
  [0.34, 0.69],
  [0.34, 0.63],
  [0.14, 0.63, true],
  [0.14, 0.4],
];
/** Two turns the same way around the blue ropes. The second goes over the first and holds the end. */
export const CLOVE_HITCH: Place[] = [
  START,
  [0.22, 0.8],
  [0.22, 0.605],
  [-0.06, 0.605],
  [-0.11, 0.585],
  [-0.06, 0.565],
  [0.06, 0.565, true],
  [0.12, 0.6],
  [0.06, 0.64],
  [-0.06, 0.64],
  [-0.11, 0.63],
  [-0.16, 0.665],
  [-0.11, 0.705],
  [-0.06, 0.69],
  [0.06, 0.69, true],
  [0.1, 0.725],
  [0.15, 0.695],
  [0.1, 0.665],
  [-0.06, 0.665],
  [-0.25, 0.66, true],
];
/** The same around the object. Its ends leave upwards and downwards. */
export const CLOVE_HITCH_OBJECT: Place[] = [
  START,
  [0.1, 0.34],
  [-0.7, 0.27],
  [-1.1, 0.44],
  [-1.8, 0.44],
  [-1.8, 0.15, true],
];
/** Two turns in opposite directions. The part between them crosses over both ends. */
export const COW_HITCH: Place[] = [
  START,
  [0.16, 0.8],
  [0.16, 0.65],
  [-0.06, 0.65],
  [-0.11, 0.67],
  [-0.06, 0.69],
  [0.06, 0.69, true],
  [0.11, 0.67],
  [0.11, 0.59],
  [0.06, 0.57],
  [-0.06, 0.57, true],
  [-0.11, 0.59],
  [-0.06, 0.61],
  [0.06, 0.61],
  [0.3, 0.6, true],
];
export const COW_HITCH_OBJECT: Place[] = [
  START,
  [0.3, 0.75],
  [0.3, 0.38],
  [-0.55, 0.48],
  [-0.8, 0.48, true],
  [-0.8, 0.28],
  [0.12, 0.33],
  [0.37, 0.33, true],
  [0.37, 0.1],
];
/** As a cow hitch, but the end goes over the part between the turns, so that rope can run. */
export const MUNTER_HITCH: Place[] = [...COW_HITCH.slice(0, -1), [0.3, 0.6]];
export const MUNTER_HITCH_OBJECT: Place[] = [
  ...COW_HITCH_OBJECT.slice(0, -3),
  [0.12, 0.33],
  [0.12, 0.1],
];
/** Once around the object, with both ends tied together. */
export const REEF_KNOT_OBJECT: Place[] = [
  START,
  [0.1, 0.42],
  [0.24, 0.42],
  [0.34, 0.5],
  [0.42, 0.5],
  [0.42, 0.26],
  [0.34, 0.26],
  [0.24, 0.34],
  [-0.5, 0.34],
  [-0.64, 0.34, true],
  [-0.76, 0.26],
  [-0.84, 0.26],
  [-0.84, 0.5, true],
  [-0.76, 0.5],
  [-0.64, 0.42],
  [-0.4, 0.42, true],
];

export interface Classical {
  readonly line: Place[];
  /** How often it crosses itself as drawn. */
  readonly own: number;
  /**
   * The fewest it can cross itself, where that is less. The second crossing of a munter hitch can
   * slide over the blue ropes until nothing is left in its loop. It is the same knot without it.
   */
  readonly fewest?: number;
}

export const CLASSICAL: Readonly<Record<string, Classical>> = {
  'overhand knot': { line: OVERHAND, own: 3 },
  'overhand knot around the blue ropes': { line: OVERHAND_BLUE, own: 3 },
  'figure-eight': { line: FIGURE_EIGHT, own: 4 },
  'figure-eight around the blue ropes': { line: FIGURE_EIGHT_BLUE, own: 4 },
  'clove hitch': { line: CLOVE_HITCH, own: 2 },
  'clove hitch around the object': { line: CLOVE_HITCH_OBJECT, own: 2 },
  'cow hitch': { line: COW_HITCH, own: 2 },
  'cow hitch around the object': { line: COW_HITCH_OBJECT, own: 4 },
  'munter hitch': { line: MUNTER_HITCH, own: 2, fewest: 1 },
  'munter hitch around the object': { line: MUNTER_HITCH_OBJECT, own: 2 },
  'reef knot around the object': { line: REEF_KNOT_OBJECT, own: 6 },
};
