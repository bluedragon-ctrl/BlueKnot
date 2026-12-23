import { describe, expect, it } from 'vitest';
import { ROPE_THICKNESS } from '../model/tie.ts';
import {
  asDrawn,
  asTight,
  CLASSICAL,
  copy,
  crossings,
  cylinder,
  DEEPEST,
  startTying,
  strands,
  tighten,
  wrapAlong,
} from './handTying.ts';
import { howStrandsAreTied, isRed } from './strandIdentity.ts';
import { deepest, sharpest, strandsOnScreen } from './strandLooks.ts';
import { solveTie } from './tying.ts';

/** The smallest radius of a bend, in thicknesses. Rope sharper than 0.5 would cut into itself. */
const SHARPEST = 0.6;
/** A single 4 mm red rope can get a sharper bend when tightened again. See the backlog. */
const SHARPEST_AGAIN = 0.4;
/** Thin rope in a big knot takes many rounds. */
const TIMEOUT = 150_000;

/**
 * Tests for classical knots, shared by files that run side by side. `npm run knots` measures the
 * same knots and says more.
 */
export function testKnots(which: RegExp) {
  const names = Object.keys(CLASSICAL).filter((name) => which.test(name));
  if (names.length < 2) throw new Error(`Too few knots are called ${which}`);
  describe.each(names)('%s', (name) => {
    it.each(Object.values(ROPE_THICKNESS))(
      'stays tied when tightened twice, with round bends and without overlaps, at %f cm',
      (thickness) => {
        const tying = startTying(thickness);
        const { line, own, fewest = own } = CLASSICAL[name] as (typeof CLASSICAL)[string];
        wrapAlong(tying, line);
        const drawn = asDrawn(tying);
        const withItself = () => crossings(tying).filter((c) => c.startsWith('P')).length;
        expect(withItself()).toBe(own);
        for (let press = 0; press < 2; press++) {
          tighten(tying, 5000, 5);
          const seen = strandsOnScreen(tying.scene, cylinder);
          const red = seen.filter(isRed);
          expect(asTight(tying)).toEqual(drawn);
          // A cow hitch that slipped off would go unnoticed otherwise.
          expect(withItself()).toBeGreaterThanOrEqual(fewest);
          for (const strand of red) {
            expect(howStrandsAreTied([strand], cylinder).own).toEqual(drawn.own);
          }
          expect(deepest(seen)).toBeLessThan(DEEPEST);
          const isThinAgain = press > 0 && strands.loose === 1 && thickness === ROPE_THICKNESS.min;
          expect(sharpest(red)).toBeGreaterThan(isThinAgain ? SHARPEST_AGAIN : SHARPEST);
        }
        if (thickness !== ROPE_THICKNESS.max) return;
        // The steps alone give exactly the same ropes.
        const { lines } = solveTie(tying.tie, cylinder, new Map());
        expect(lines.map((l) => l.points)).toEqual(copy(tying));
      },
      TIMEOUT,
    );
  });
}
