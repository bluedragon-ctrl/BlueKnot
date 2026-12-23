import { describe, expect, it } from 'vitest';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { CLASSICAL, copy, cylinder, startTying, strands, tighten, wrapAlong } from './handTying.ts';
import { howTied, isStillTied } from './knotIdentity.ts';
import { solveTie } from './tying.ts';

/** Rope taken out in one go, in centimetres. The result does not depend on it. */
const EACH = 5;

/**
 * Tests for classical knots, shared by files that run side by side. `npm run knots` measures more,
 * such as how they look and what a second press of Tighten does.
 *
 * `broken` lists cases that come undone although they should not, as "knot, blue strands, red
 * strands, thickness". These tests fail when one of them starts to work, so that it is taken off.
 */
export function testKnots(names: readonly string[], broken: readonly string[] = []) {
  describe.each(names)('%s', (name) => {
    const { line, own } = CLASSICAL[name] as (typeof CLASSICAL)[string];

    for (const thickness of Object.values(ROPE_THICKNESS)) {
      const isBroken = broken.includes(`${name}, ${strands.fixed}, ${strands.loose}, ${thickness}`);
      const test = isBroken ? it.fails : it;

      test(`stays tied when tightened at ${thickness} cm`, () => {
        const tying = startTying(thickness);
        wrapAlong(tying, line);
        const before = howTied(tying.scene, cylinder);
        expect(before.crossings).toBe(own);
        tighten(tying, 5000, EACH);
        expect(isStillTied(howTied(tying.scene, cylinder), before, own)).toBe(true);
        // The steps alone give the same ropes.
        const { lines } = solveTie(tying.tie, cylinder, new Map());
        expect(lines.map((l) => l.points)).toEqual(copy(tying));
      });
    }
  });
}
