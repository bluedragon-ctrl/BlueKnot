/** Places along the path of a loose rope, counted as in `Crossing`. */
import type { SurfacePosition } from '../model/geometry.ts';
import type { InSpace, Opening, Pin } from '../model/network.ts';
import type { Crossing } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { between, distanceBetween, type Route, routeLength } from './route.ts';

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

/**
 * Divides long pieces of a route, which does not change how it lies. Pieces that are known in space
 * stay whole, as new places would lie on the surface instead.
 */
export function addPlaces(
  part: ShapePart,
  { route, crossings, openings, pins }: Laid,
  spacing: number,
  space: InSpace = [],
) {
  const stops = [route.start, ...route.path];
  const path: SurfacePosition[] = [];
  /** The new number of each old place. */
  const numbers = [0];
  for (let i = 1; i < stops.length; i++) {
    const from = stops[i - 1] as SurfacePosition;
    const to = stops[i] as SurfacePosition;
    const isKnown = space[i - 1] && space[i];
    const pieces = isKnown ? 1 : Math.max(1, Math.round(distanceBetween(part, from, to) / spacing));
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
    pins: pins.map((p) => ({ ...p, from: renumber(p.from), to: renumber(p.to) })),
  };
  return { laid, renumber };
}
