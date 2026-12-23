import { describe, expect, it } from 'vitest';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { CLASSICAL, cylinder, strands, wrapAlong } from './handTying.ts';
import { howRopesAreTied, howStrandsAreTied, isRed } from './strandIdentity.ts';
import { deepest, sharpest, strandsOnScreen } from './strandLooks.ts';
import { createTying, solveTie, type Tying } from './tying.ts';

/** Strands may be this deep inside each other once tight, in parts of their thickness. */
const DEEPEST = 0.1;
/** The smallest radius of a bend, in thicknesses. Rope sharper than 0.5 would cut into itself. */
const SHARPEST = 0.6;
/** Thin rope in a big knot takes many rounds. */
const TIMEOUT = 150_000;

function tie(name: string, thickness: number): Tying {
  const tying = createTying(cylinder, thickness, () => {}, [], strands, { in3D: true });
  wrapAlong(tying, (CLASSICAL[name] as (typeof CLASSICAL)[string]).line);
  return tying;
}

export function pullTight(tying: Tying) {
  const pull = tying.startTightening('P');
  let state = pull.advance(5);
  while (!(state.ready && state.tight)) state = pull.advance(5);
  pull.finish();
}

/**
 * Shared by files that run side by side. Mixing single and doubled ropes is left to
 * `npm run ropes3d`, as this takes long.
 */
export function testKnots3D(names: readonly string[]) {
  const isMixed = strands.fixed !== strands.loose;
  describe.skipIf(isMixed).each(names)('%s in 3D', (name) => {
    // Drawn loose at this thickness, all knots are as they should be. Thicker rope is not always.
    const { scene } = tie(name, ROPE_THICKNESS.mid);
    const drawn = howRopesAreTied({ ...scene, flat: scene.lines }, cylinder);

    it.each(Object.values(ROPE_THICKNESS))(
      'stays tied, with round bends and without overlaps, at %f cm',
      (thickness) => {
        const tying = tie(name, thickness);
        pullTight(tying);
        const seen = strandsOnScreen(tying.scene, cylinder);
        const red = seen.filter(isRed);
        expect(howRopesAreTied(tying.scene, cylinder)).toEqual(drawn);
        for (const strand of red) {
          expect(howStrandsAreTied([strand], cylinder).own).toEqual(drawn.own);
        }
        expect(deepest(seen)).toBeLessThan(DEEPEST);
        expect(sharpest(red)).toBeGreaterThan(SHARPEST);
        if (thickness !== ROPE_THICKNESS.max) return;
        // The steps alone give exactly the same ropes.
        const { lines } = solveTie(tying.tie, cylinder, new Map());
        expect(lines).toEqual(tying.scene.lines);
      },
      TIMEOUT,
    );
  });
}
