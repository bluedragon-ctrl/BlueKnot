import { describe, expect, it } from 'vitest';
import {
  AROUND_BLUE,
  asDrawn,
  asTight,
  BEND_SIZES,
  cylinder,
  DEEPEST,
  highest,
  OVERHAND,
  overlap,
  tighten,
  tyingWith,
} from './handTying.ts';
import { isRed } from './strandIdentity.ts';
import { sharpest, strandsOnScreen } from './strandLooks.ts';

/** The smallest radius of a bend, in thicknesses. Rope sharper than 0.5 would cut into itself. */
const SHARPEST = 0.6;

describe.each(BEND_SIZES)('at %s cm rope thickness', (thickness) => {
  it.each([
    ['overhand knot', OVERHAND],
    ['loop around the blue ropes', AROUND_BLUE],
  ])('never unties or pinches a tight %s', (_name, places) => {
    // A little lower or higher changes how the ropes meet.
    for (const down of [0, 0.012]) {
      const moved = places.map(([u, v, under = false], i): (typeof places)[number] => [
        u,
        i > 1 ? v - down : v,
        under,
      ]);
      const tying = tyingWith(thickness, moved);
      const before = asDrawn(tying);
      expect(tighten(tying, 5000, 5).amount).toBeGreaterThan(5);
      expect(asTight(tying)).toEqual(before);
      expect(overlap(tying)).toBeLessThan(DEEPEST);
      const red = strandsOnScreen(tying.scene, cylinder).filter(isRed);
      expect(sharpest(red)).toBeGreaterThan(SHARPEST);
      // Nothing is pushed far off the object.
      expect(highest(tying)).toBeLessThan(6.5 * thickness);
    }
  });
});
