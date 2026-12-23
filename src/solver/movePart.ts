import type { SurfacePosition } from '../model/geometry.ts';
import type { Opening } from '../model/network.ts';
import { type Crossing, type RopeSpec, ropeWidth } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { length, subtract } from '../shapes/vector.ts';
import { between, distanceBetween, type Route, routeLength } from './route.ts';
import { createTightener, type TightenInput } from './tighten.ts';

/** Distance between rope points while moving, in centimetres. */
const SPACING = 0.75;
/** Rope beside the held place follows up to this far along it, plus some widths of the rope. */
const REACH = 6;
const REACH_WIDTHS = 2;
/** Rounds before rope points are added where the rope got longer. */
const ROUNDS = 6;
/** The rope is there when it is this close to the target, in centimetres. */
const THERE = 0.02;
/** Something holds the rope when it gets less than this much closer in `ROUNDS` rounds. */
const PROGRESS = 0.1;

export interface Moved {
  readonly route: Route;
  readonly crossings: readonly Crossing[];
  readonly openings: readonly Opening[];
  /** The held place, counted along the path as in `Crossing`. */
  readonly place: number;
  /** No more rope to take from the end. */
  readonly taut: boolean;
  /** Another rope, a knot or a hook is in the way. */
  readonly stopped: boolean;
}

interface Laid {
  readonly route: Route;
  readonly crossings: readonly Crossing[];
  readonly openings: readonly Opening[];
}

/** Centimetres of a route before a place, counted as in `Crossing`. */
export function lengthBefore(part: ShapePart, { start, path }: Route, place: number): number {
  const whole = Math.min(Math.floor(place), path.length);
  const passed = routeLength(part, { start, path: path.slice(0, whole) });
  const next = path[whole];
  return next
    ? passed + distanceBetween(part, path[whole - 1] ?? start, next) * (place - whole)
    : passed;
}

/**
 * Moves the place `at` centimetres along a loose rope towards `target`.
 *
 * The rope beside it follows, and the rest stays exactly where it is, as if it had full grip. The
 * rope gets longer or shorter, and its end stays. It keeps all crossings, so it stops at ropes it
 * does not cross yet. Only a loop lying on or under a rope can be moved off it.
 *
 * The result depends on the target only, not on how the mouse got there.
 */
export function movePart(
  { network, part, rope, others, ...input }: TightenInput,
  at: number,
  target: SurfacePosition,
): Moved {
  const spec = network.ropes.get(rope) as RopeSpec;
  const reach = REACH + REACH_WIDTHS * ropeWidth(spec);
  const lift = spec.thickness / 2;
  const surface = part.toPoint(target);
  const out = part.normal(surface);
  const goal = {
    x: surface.x + out.x * lift,
    y: surface.y + out.y * lift,
    z: surface.z + out.z * lift,
  };

  const { route, crossings } = input;
  let laid: Laid = addPlaces(part, { route, crossings, openings: network.openings ?? [] }).laid;
  let place = placeAt(part, laid.route, at);
  const awayFrom = (route: Route, index: number) => {
    const point = part.toPoint(route.path[index - 1] ?? route.start);
    return length(subtract(point, surface));
  };
  let away = awayFrom(laid.route, place);
  const result = (taut: boolean, stopped: boolean): Moved => ({ ...laid, place, taut, stopped });

  while (away > THERE) {
    const solver = createTightener({ network, part, rope, others, ...laid, keepPlaces: true });
    let kept = true;
    for (let n = 0; n < ROUNDS && kept; n++) kept = solver.drag(place, goal, reach);
    const next = { ...solver.current(), openings: laid.openings };
    if (routeLength(part, next.route) > spec.length) return result(true, false);
    const now = awayFrom(next.route, place);
    if (now >= away) return result(false, true);
    const progress = away - now;
    away = now;
    const spaced = addPlaces(part, next);
    laid = spaced.laid;
    place = spaced.renumber(place);
    if (away > THERE && (!kept || progress < PROGRESS)) return result(false, true);
  }
  return result(false, false);
}

/** Number of the place nearest to `at` centimetres. Both ends stay, so they are never held. */
function placeAt(part: ShapePart, { start, path }: Route, at: number): number {
  let passed = 0;
  let best = 1;
  let nearest = Number.POSITIVE_INFINITY;
  for (let i = 1; i < path.length; i++) {
    passed += distanceBetween(part, path[i - 2] ?? start, path[i - 1] as SurfacePosition);
    if (Math.abs(passed - at) >= nearest) break;
    nearest = Math.abs(passed - at);
    best = i;
  }
  return best;
}

/** Divides long pieces of a route, which does not change how it lies. */
function addPlaces(part: ShapePart, { route, crossings, openings }: Laid) {
  const stops = [route.start, ...route.path];
  const path: SurfacePosition[] = [];
  /** The new number of each old place. */
  const numbers = [0];
  for (let i = 1; i < stops.length; i++) {
    const from = stops[i - 1] as SurfacePosition;
    const to = stops[i] as SurfacePosition;
    const pieces = Math.max(1, Math.round(distanceBetween(part, from, to) / SPACING));
    for (let k = 1; k < pieces; k++) path.push(between(from, to, k / pieces));
    path.push(to);
    numbers.push(path.length);
  }
  const renumber = (place: number) => {
    const whole = Math.min(Math.floor(place), numbers.length - 1);
    const from = numbers[whole] as number;
    return from + ((numbers[whole + 1] ?? from) - from) * (place - whole);
  };
  const laid: Laid = {
    route: { start: route.start, path },
    crossings: crossings.map((c) => ({
      ...c,
      at: renumber(c.at),
      ...(c.with === undefined ? {} : { with: renumber(c.with) }),
    })),
    openings: openings.map((o) => ({ ...o, until: renumber(o.until) })),
  };
  return { laid, renumber };
}
