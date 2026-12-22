import type { SurfacePosition } from '../model/geometry.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { length, subtract } from '../shapes/vector.ts';

/** The last part of a dragged rope swings freely. Rope further back stays where it was laid. */
const FREE = 6;
/** Distance between the stored places of a laid rope, in centimetres. */
const STEP = 1.5;
/** A dragged end moves in steps this small, so how fast it is dragged hardly matters. */
const MOVE = 0.5;

/** The loose part of a rope: where it is fixed, and the places it passes. The last is its end. */
export interface Route {
  readonly start: SurfacePosition;
  readonly path: readonly SurfacePosition[];
}

/** A place on the way from `a` to `b`, going the shorter way round. */
export function between(a: SurfacePosition, b: SurfacePosition, t: number): SurfacePosition {
  const turn = b.u - a.u - Math.round(b.u - a.u);
  const u = a.u + turn * t;
  return { part: a.part, u: u - Math.floor(u), v: a.v + (b.v - a.v) * t };
}

/** Straight distance between two places. Close to the distance along the surface when short. */
export function distanceBetween(part: ShapePart, a: SurfacePosition, b: SurfacePosition): number {
  return length(subtract(part.toPoint(b), part.toPoint(a)));
}

/** Rope used by a route, measured on the surface so it does not depend on the thickness. */
export function routeLength(part: ShapePart, { start, path }: Route): number {
  let total = 0;
  let previous = start;
  for (const place of path) {
    total += distanceBetween(part, previous, place);
    previous = place;
  }
  return total;
}

/** How often a route goes around the object. */
export function routeTurns({ start, path }: Route): number {
  let total = 0;
  let previous = start;
  for (const { u } of path) {
    total += u - previous.u - Math.round(u - previous.u);
    previous = { ...previous, u };
  }
  return Math.abs(total);
}

/**
 * Drags the end of a rope over the surface towards `target`.
 *
 * Rope is laid down behind the end and stays there. Moving back picks it up again, so the rope
 * unwinds. The end stops when the rope is used up.
 *
 * The first `firm` places are tied tight. They are only picked up when the end is really there, so
 * that a small knot close to the end does not come undone by itself.
 */
export function dragEnd(
  part: ShapePart,
  route: Route,
  target: SurfacePosition,
  ropeLength: number,
  firm = 0,
): { readonly route: Route; readonly taut: boolean } {
  const { start } = route;
  const laid = route.path.slice(0, -1);
  const from = route.path.at(-1) as SurfacePosition;
  let end = from;
  let laidLength = routeLength(part, { start, path: laid });
  let taut = false;

  const steps = Math.ceil(distanceBetween(part, from, target) / MOVE);
  for (let i = 1; i <= steps; i++) {
    const next = between(from, target, i / steps);

    // Pick up laid rope that the end has come back to. Only the most recent rope counts, so
    // passing close to an earlier turn does nothing.
    while (laid.length > 0) {
      const before = laid.at(-2) ?? start;
      const near = laid.length <= firm ? STEP : FREE;
      if (distanceBetween(part, before, next) >= near) break;
      laidLength -= distanceBetween(part, before, laid.pop() as SurfacePosition);
    }

    const last = laid.at(-1) ?? start;
    const free = distanceBetween(part, last, next);
    if (laidLength + free > ropeLength) {
      taut = true;
      break;
    }
    // The end cannot be pushed into the place where the rope is fixed.
    if (laid.length === 0 && free < STEP) continue;
    if (free > FREE + STEP) {
      const place = between(last, next, STEP / free);
      laidLength += distanceBetween(part, last, place);
      laid.push(place);
    }
    end = next;
  }
  return { route: { start, path: [...laid, end] }, taut };
}
