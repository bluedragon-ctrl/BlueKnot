import { describe, expect, it } from 'vitest';
import {
  AROUND_BLUE,
  BEND_SIZES,
  crossings,
  folds,
  OVERHAND,
  strands,
  tighten,
  tyingWith,
} from './handTying.ts';

/**
 * The edge of a single rope can be pinched at a place or two, as the outer edges of a doubled one can.
 * For doubled ropes this counts strands, which never fold.
 */
const MOST_FOLDS = strands.loose === 1 ? 2 : 0;

const summary = (list: string[]) => [...list].sort();

describe.each(BEND_SIZES)('at %s cm rope thickness', (thickness) => {
  it.each([
    ['overhand knot', OVERHAND],
    ['overhand knot around the blue ropes', AROUND_BLUE],
  ])('never folds a strand back in a tight %s, and keeps it tied', (_name, places) => {
    // A little lower or higher changes how the ropes meet.
    for (const down of [0, 0.012]) {
      const moved = places.map(([u, v, under = false], i): (typeof places)[number] => [
        u,
        i > 1 ? v - down : v,
        under,
      ]);
      const tying = tyingWith(thickness, moved);
      const before = summary(crossings(tying));
      tighten(tying);
      expect(summary(crossings(tying))).toEqual(before);
      for (const line of tying.scene.lines)
        expect(folds(line, thickness)).toBeLessThanOrEqual(MOST_FOLDS);
    }
  });
});
