import type { SurfacePosition, Vec3 } from '../model/geometry.ts';
import type { Opening, Pin } from '../model/network.ts';
import { type Crossing, type Passing, type RopeSpec, ropeWidth } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { length, subtract } from '../shapes/vector.ts';
import { createPassages, type Meeting } from './passing.ts';
import { between, distanceBetween, type Route, routeLength } from './route.ts';
import { createTightener, NARROWEST, SPACING, type TightenInput } from './tighten.ts';

/** Rope beside the held place follows up to this far along it, plus some widths of the rope. */
const REACH = 6;
const REACH_WIDTHS = 2;
/** Rounds before rope points are added where the rope got longer. */
const ROUNDS = 6;
/** The rope is there when it is this close to the target, in centimetres. */
const THERE = 0.02;
/** Something holds the rope when it gets less than this much closer in `ROUNDS` rounds. */
const PROGRESS = 0.1;
/** Rope is only picked up again after the held place came back this far, in centimetres. */
const BACK = 1;
/** Rope counts as straight up to this many times the distance between its ends. */
const STRAIGHT = 1.2;

export interface Moved {
  readonly route: Route;
  readonly crossings: readonly Crossing[];
  readonly openings: readonly Opening[];
  /** Pins move along with the rope they are on. */
  readonly pins: readonly Pin[];
  /** The held place, counted along the path as in `Crossing`. */
  readonly place: number;
  /** No more rope to take from the end. */
  readonly taut: boolean;
  /** Another rope, a knot or a hook is in the way. */
  readonly stopped: boolean;
  /** What it passed on the way. With these, the same move gives the same result again. */
  readonly passing: readonly Passing[];
  /** The part of them that was really crossed. The others were only touched. */
  readonly crossed: readonly Passing[];
  /** It should go under a rope, but a knot is in the way. */
  readonly blocked: boolean;
}

interface Laid {
  readonly route: Route;
  readonly crossings: readonly Crossing[];
  readonly openings: readonly Opening[];
  readonly pins: readonly Pin[];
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
 * rope gets longer or shorter, and its end stays. Crossings it has are kept, except that a loop
 * lying on or under a rope can be moved off it.
 *
 * A held place that moves back along the rope picks it up again, instead of folding it.
 *
 * Ropes in `passing` are passed over or under. At others, `meeting` decides. The result depends
 * on these and the target only, not on how the mouse got there.
 */
export function movePart(
  { network, part, rope, others, ...input }: TightenInput,
  at: number,
  target: SurfacePosition,
  passing: readonly Passing[] = [],
  meeting: Meeting = 'stop',
): Moved {
  const spec = network.ropes.get(rope) as RopeSpec;
  const reach = REACH + REACH_WIDTHS * ropeWidth(spec);
  const lift = spec.thickness / 2;
  // Narrow rope needs closer points here, or small loops of it get past the hand.
  const spacing = SPACING * Math.min(1, ropeWidth(spec) / NARROWEST);
  const surface = part.toPoint(target);
  const out = part.normal(surface);
  const goal = {
    x: surface.x + out.x * lift,
    y: surface.y + out.y * lift,
    z: surface.z + out.z * lift,
  };

  const { route, crossings, pins = [] } = input;
  let laid: Laid = addPlaces(
    part,
    { route, crossings, openings: network.openings ?? [], pins },
    spacing,
  ).laid;
  let place = placeAt(part, laid.route, at);
  const awayFrom = (route: Route, index: number) => {
    const point = part.toPoint(route.path[index - 1] ?? route.start);
    return length(subtract(point, surface));
  };
  let away = awayFrom(laid.route, place);
  const passages = createPassages(passing, meeting);
  const oldLength = routeLength(part, laid.route);
  const result = (taut: boolean, stopped: boolean): Moved => {
    const passed = passages.list.map(({ rope, at, under }): Passing => ({ rope, at, under }));
    return {
      ...laid,
      place,
      taut,
      stopped,
      passing: passed,
      crossed: passed.filter((_, i) => passages.list[i]?.crossed),
      blocked: passages.list.some((p) => p.blocked),
    };
  };

  const solverFor = (laid: Laid) =>
    createTightener({ network, part, rope, others, ...laid, keepPlaces: true });
  const origin = part.toPoint(laid.route.path[place - 1] ?? laid.route.start);
  const room = reach / 2;
  while (away > THERE) {
    let solver = solverFor(laid);
    const shorter = pickUp(part, laid, place, { at, origin, oldLength, room, spacing });
    if (shorter) {
      // Something can lie inside the fold. It would suddenly be crossed.
      const other = solverFor(shorter.laid);
      if (countCrossings(other.current()) === countCrossings(solver.current())) {
        solver = other;
        ({ laid, place } = shorter);
      }
    }
    const ownAt = placesBefore(part, laid.route, place, oldLength);
    const hand = { index: place, target: goal, reach, passages, ownAt };
    let kept = true;
    for (let n = 0; n < ROUNDS && kept; n++) kept = solver.drag(hand);
    const next = { ...solver.current(), openings: laid.openings, pins: laid.pins };
    if (routeLength(part, next.route) > spec.length) return result(true, false);
    const now = awayFrom(next.route, place);
    if (now >= away) return result(false, true);
    const progress = away - now;
    away = now;
    const spaced = addPlaces(part, next, spacing);
    laid = spaced.laid;
    place = spaced.renumber(place);
    if (away > THERE && (!kept || progress < PROGRESS)) return result(false, true);
  }
  return result(false, false);
}

const countCrossings = ({ crossings }: Pick<Laid, 'crossings'>) =>
  crossings.filter((c) => !c.idle).length;

/**
 * Takes out the rope that the held place has come back along, on either side of it. `at` and
 * `origin` say where it was taken. Returns nothing when there is no such rope.
 */
function pickUp(
  part: ShapePart,
  { route, crossings, openings, pins }: Laid,
  place: number,
  taken: { at: number; origin: Vec3; oldLength: number; room: number; spacing: number },
): { laid: Laid; place: number } | undefined {
  const { at, origin, oldLength, room, spacing } = taken;
  const before = placesBefore(part, route, place, oldLength);
  const points = [route.start, ...route.path].map((p) => part.toPoint(p));
  const held = points[place] as Vec3;
  const last = points.length - 1;
  /** The nearest place on one side from where the rope can go straight to the held place. */
  const straightFrom = (way: 1 | -1): number => {
    let rope = 0;
    for (let i = place + way; i > 0 && i < last; i += way) {
      const point = points[i] as Vec3;
      rope += length(subtract(point, points[i - way] as Vec3));
      if (crossings.some((c) => isBetween(c.at, i, place) || isBetween(c.with, i, place))) break;
      const along = ((before[i] as number) - at) * way;
      const old = length(subtract(point, origin));
      const now = length(subtract(point, held));
      const wasStraight = along > 0 && along < STRAIGHT * old;
      if (wasStraight && now > room && now < old - BACK && rope > STRAIGHT * now) return i;
    }
    return place;
  };
  const from = straightFrom(-1);
  const to = straightFrom(1);
  if (from === place && to === place) return undefined;
  // Places next to the held one stay when there is nothing to take out on that side.
  const cutBefore = Math.max(0, place - from - 1);
  const cutAfter = Math.max(0, to - place - 1);
  const renumber = (n: number) => {
    if (n >= to && cutAfter > 0) return n - cutBefore - cutAfter;
    return n >= place ? n - cutBefore : n;
  };
  const isLeft = (n: number) =>
    !(cutBefore > 0 && n > from && n < place) && !(cutAfter > 0 && n > place && n < to);
  const path = route.path.filter((_, i) => isLeft(i + 1));
  // Only what is left of a pin holds, and a pin that was picked up is gone.
  const pinsLeft = pins.flatMap((pin): Pin[] => {
    let [first, end] = [pin.from, pin.to];
    while (first <= end && !isLeft(first)) first++;
    while (end >= first && !isLeft(end)) end--;
    return first <= end ? [{ from: renumber(first), to: renumber(end) }] : [];
  });
  const laid: Laid = {
    route: { start: route.start, path },
    crossings: crossings.map((c) => ({
      ...c,
      at: renumber(c.at),
      ...(c.with === undefined ? {} : { with: renumber(c.with) }),
    })),
    openings: openings.map((o) => ({ ...o, until: renumber(o.until) })),
    pins: pinsLeft,
  };
  const spaced = addPlaces(part, laid, spacing);
  return { laid: spaced.laid, place: spaced.renumber(place - cutBefore) };
}

function isBetween(n: number | undefined, a: number, b: number): boolean {
  return n !== undefined && n >= Math.min(a, b) && n <= Math.max(a, b);
}

/**
 * Centimetres of rope before each place, as the rope lay before it was moved. The rope behind the
 * held place only shifted along, by as much as the rope got longer.
 */
function placesBefore(part: ShapePart, route: Route, held: number, oldLength: number) {
  const before = [0];
  route.path.forEach((place, i) => {
    const size = distanceBetween(part, route.path[i - 1] ?? route.start, place);
    before.push((before[i] as number) + size);
  });
  const added = (before.at(-1) as number) - oldLength;
  return before.map((size, i) => (i > held ? size - added : size));
}

/** Number of the place nearest to `at` centimetres. Both ends stay, so they are never held. */
export function placeAt(part: ShapePart, { start, path }: Route, at: number): number {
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
export function addPlaces(
  part: ShapePart,
  { route, crossings, openings, pins }: Laid,
  spacing: number,
) {
  const stops = [route.start, ...route.path];
  const path: SurfacePosition[] = [];
  /** The new number of each old place. */
  const numbers = [0];
  for (let i = 1; i < stops.length; i++) {
    const from = stops[i - 1] as SurfacePosition;
    const to = stops[i] as SurfacePosition;
    const pieces = Math.max(1, Math.round(distanceBetween(part, from, to) / spacing));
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
    pins: pins.map((p) => ({ from: renumber(p.from), to: renumber(p.to) })),
  };
  return { laid, renumber };
}
