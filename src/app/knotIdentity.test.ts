import { expect, it } from 'vitest';
import {
  asDrawn,
  asTight,
  CLASSICAL,
  cylinder,
  HITCH,
  HOOK,
  ON_TOP,
  type Place,
  START,
  startTying,
  wrap,
  wrapAlong,
} from './handTying.ts';
import { howTied, isStillTied } from './knotIdentity.ts';
import { howStrandsAreTied, isRed } from './strandIdentity.ts';
import { strandsOnScreen } from './strandLooks.ts';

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

it.each(['figure-eight', 'cow hitch around the object', 'reef knot around the object'])(
  'keeps a %s through many short presses of Tighten',
  (name) => {
    const tying = startTying(1);
    wrapAlong(tying, (CLASSICAL[name] as (typeof CLASSICAL)[string]).line);
    const before = asDrawn(tying);
    let presses = 0;
    for (let tight = false; !tight; presses++) {
      const pull = tying.startTightening('P');
      let state = pull.advance(2, 2);
      while (!state.tight && !(state.ready && state.amount > 1.9)) state = pull.advance(2, 2);
      pull.finish();
      ({ tight } = state);
      // The strands of a loose doubled rope can cross, so its centre line says little until then.
      for (const strand of strandsOnScreen(tying.scene, cylinder).filter(isRed)) {
        expect(howStrandsAreTied([strand], cylinder).own).toEqual(before.own);
      }
    }
    expect(presses).toBeGreaterThan(5);
    expect(asTight(tying)).toEqual(before);
  },
  60_000,
);
