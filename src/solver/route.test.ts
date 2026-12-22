import { describe, expect, it } from 'vitest';
import type { SurfacePosition } from '../model/geometry.ts';
import { createCylinder } from '../shapes/cylinder.ts';
import { distanceBetween, dragEnd, type Route, routeLength, routeTurns } from './route.ts';

const cylinder = createCylinder(15, 80);
const at = (u: number, v: number): SurfacePosition => ({ part: 'body', u: u - Math.floor(u), v });
const start: Route = { start: at(0.1, 0.9), path: [at(0.1, 0.8)] };

/** Drags around the object in small moves, as a pointer would. */
function wind(route: Route, from: number, to: number, height: (turns: number) => number, L = 1000) {
  let current = route;
  let taut = false;
  const moves = Math.ceil(Math.abs(to - from) * 60);
  for (let i = 1; i <= moves; i++) {
    const turns = from + ((to - from) * i) / moves;
    ({ route: current, taut } = dragEnd(cylinder, current, at(0.1 + turns, height(turns)), L));
  }
  return { route: current, taut };
}
const down = (turns: number) => 0.8 - 0.1 * turns;

it.each([1, -1])('wraps several times around, in direction %i', (way) => {
  const { route, taut } = wind(start, 0, 4 * way, (t) => down(Math.abs(t)));
  expect(taut).toBe(false);
  expect(routeTurns(route)).toBeCloseTo(4, 6);
  expect(route.path.at(-1)?.v).toBeCloseTo(0.4, 6);
});

it('leaves earlier turns where they were laid', () => {
  const two = wind(start, 0, 2, down).route;
  const four = wind(two, 2, 4, down).route;
  const kept = two.path.length - 6;
  expect(four.path.slice(0, kept)).toEqual(two.path.slice(0, kept));
});

it('keeps separate turns when they are laid over each other', () => {
  const { route } = wind(start, 0, 3, () => 0.8);
  expect(routeTurns(route)).toBeCloseTo(3, 6);
});

it('unwinds when dragged back', () => {
  const wound = wind(start, 0, 3, down).route;
  const { route } = wind(wound, 3, 0, down);
  expect(routeTurns(route)).toBeLessThan(0.01);
  expect(routeLength(cylinder, route)).toBeLessThan(12);
});

it('stops when the rope is used up, and can move back', () => {
  const { route, taut } = wind(start, 0, 5, down, 200);
  expect(taut).toBe(true);
  expect(routeLength(cylinder, route)).toBeGreaterThan(198);
  expect(routeLength(cylinder, route)).toBeLessThanOrEqual(200);

  const back = dragEnd(cylinder, route, route.path.at(-6) as SurfacePosition, 200);
  expect(back.taut).toBe(false);
  expect(routeLength(cylinder, back.route)).toBeLessThan(195);
});

it('lays nearly the same rope for a fast and a slow drag', () => {
  const target = at(0.4, 0.6);
  const fast = dragEnd(cylinder, start, target, 1000).route;
  let slow = start;
  for (let i = 1; i <= 100; i++) {
    slow = dragEnd(cylinder, slow, at(0.1 + 0.003 * i, 0.8 - 0.002 * i), 1000).route;
  }
  expect(Math.abs(routeLength(cylinder, fast) - routeLength(cylinder, slow))).toBeLessThan(0.5);
});

describe('near the fixed point', () => {
  it('never shrinks to nothing', () => {
    const { route } = dragEnd(cylinder, start, start.start, 1000);
    const end = route.path.at(-1) as SurfacePosition;
    expect(distanceBetween(cylinder, route.start, end)).toBeGreaterThan(1);
  });
});
