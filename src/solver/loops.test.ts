import { describe, expect, it } from 'vitest';
import { findThreaded } from './loops.ts';

/** A crossing of the rope with itself, in centimetres along it. */
const meet = (at: number, other: number, side: 1 | -1, under: boolean) => ({
  at,
  with: other,
  side,
  under,
});

describe('a loop pulled through another loop', () => {
  it('is found as drawn', () => {
    const own = [
      meet(88.9, 24, -1, false),
      meet(98.7, 29.2, 1, true),
      meet(119.9, 65.6, -1, false),
      meet(153, 58.9, 1, false),
      meet(169.3, 40, -1, true),
    ];
    expect(findThreaded(own, 12.8)).toMatchObject([{ from: 119.9, to: 153 }]);
  });

  it('is found in a tight knot, where both sides are crossed at almost the same place', () => {
    // Doubled 16 mm rope, after the first press of Tighten. The second one pulled the loop out.
    const own = [
      meet(45.2, 34.4, 1, true),
      meet(53.6, 29.2, -1, false),
      meet(59.5, 34.4, 1, true),
      meet(59.5, 45.2, -1, false),
      meet(113.6, 36.5, -1, true),
      meet(113.7, 43.1, 1, false),
    ];
    expect(findThreaded(own, 12.8)).toEqual([]);
    const found = findThreaded(own, 12.8, 0.8);
    expect(found.length).toBeGreaterThan(0);
    for (const { from, to } of found) expect([from, to]).toEqual([59.5, 113.6]);
  });
});
