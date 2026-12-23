import { expect, it } from 'vitest';
import {
  CLASSICAL,
  cylinder,
  HITCH,
  HOOK,
  ON_TOP,
  type Place,
  START,
  startTying,
  tighten,
  wrap,
  wrapAlong,
} from './handTying.ts';
import { howTied, isStillTied } from './knotIdentity.ts';

const drawn = (places: readonly Place[], draw = wrapAlong) => {
  const tying = startTying(0.6);
  draw(tying, places);
  return howTied(tying.scene, cylinder);
};
const classical = (name: string) => drawn((CLASSICAL[name] as (typeof CLASSICAL)[string]).line);

it('gives the numbers from knot theory', () => {
  expect(drawn([START, [0.1, 0.2]]).own).toBe(1);
  expect(classical('overhand knot').own).toBe(3);
  expect(classical('overhand knot around the blue ropes').own).toBe(3);
  expect(classical('figure-eight').own).toBe(5);
  expect(classical('figure-eight around the blue ropes').own).toBe(5);
  expect(classical('reef knot around the object').own).toBe(9);
});

it('does not depend on how the ropes lie', () => {
  const straight = drawn([START, [0.1, 0.2]]);
  // Across the blue ropes and back, and in curves.
  expect(drawn(ON_TOP, wrap).around).toBe(straight.around);
  expect(drawn([START, [0.4, 0.6], [0.2, 0.4], [0.3, 0.2]]).around).toBe(straight.around);
  const lower = HOOK.map(([u, v, under = false], i): Place => [u, i > 1 ? v - 0.012 : v, under]);
  expect(drawn(lower, wrap).around).toBe(drawn(HOOK, wrap).around);
});

it('tells knots around something apart', () => {
  const all = [
    drawn([START, [0.1, 0.2]]),
    drawn(HOOK, wrap),
    drawn(HITCH, wrap),
    ...['clove hitch', 'munter hitch'].flatMap((name) => [
      classical(name),
      classical(`${name} around the object`),
    ]),
    classical('cow hitch around the object'),
  ];
  expect(new Set(all.map(({ own, around }) => `${own} ${around}`)).size).toBe(all.length);
});

it('notices a knot that came undone', () => {
  const before = classical('figure-eight');
  const straight = drawn([START, [0.1, 0.2]]);
  expect(isStillTied(straight, before, 4)).toBe(false);
  expect(isStillTied(before, before, 4)).toBe(true);
  // A cow hitch looks like a straight rope otherwise.
  expect(isStillTied(straight, classical('cow hitch'), 2)).toBe(false);
});

// A new press of Tighten spreads the rope points anew, too far apart for a tight knot. Crossings are
// lost before it even starts to pull. See "Knots come undone" in the backlog.
it.fails.each(['figure-eight', 'reef knot around the object'])(
  'keeps a %s when Tighten is pressed again',
  (name) => {
    const { line, own } = CLASSICAL[name] as (typeof CLASSICAL)[string];
    const tying = startTying(0.4);
    wrapAlong(tying, line);
    const before = howTied(tying.scene, cylinder);
    tighten(tying, 5000, 5);
    // It is lost right away, long before everything has come out.
    tighten(tying, 20, 5);
    expect(isStillTied(howTied(tying.scene, cylinder), before, own)).toBe(true);
  },
);
