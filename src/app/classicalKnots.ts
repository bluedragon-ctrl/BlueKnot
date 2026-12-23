import { describe, expect, it } from 'vitest';
import { type Crossing, ROPE_THICKNESS } from '../model/tie.ts';
import { looseRope } from '../solver/looseRopes.ts';
import { createTightener } from '../solver/tighten.ts';
import { CLASSICAL, copy, cylinder, loose, startTying, tighten, wrapAlong } from './handTying.ts';
import { howTied, isStillTied } from './knotIdentity.ts';
import { solveTie, type Tying } from './tying.ts';

/** Rope taken out in one go, in centimetres. The result does not depend on it. */
const EACH = 5;

const inOrder = (crossings: readonly Crossing[]) =>
  [...crossings]
    .sort((a, b) => a.at - b.at || a.rope.localeCompare(b.rope))
    .map(({ rope, under }) => `${under ? 'under' : 'over'} ${rope}`);

const storedCrossings = (tying: Tying) => inOrder(loose(tying).crossings);

/** The crossings that a new press of Tighten begins with. */
function crossingsAtStart({ scene }: Tying): string[] {
  const { network, flat } = scene;
  const others = flat.filter((line) => !line.along);
  const input = { network, part: cylinder, rope: 'P', others, ...looseRope(network, 'P') };
  return inOrder(createTightener(input).tightenTo(0).crossings);
}

/**
 * Tests for classical knots, shared by files that run side by side. `npm run knots` measures more,
 * such as how they look.
 */
export function testKnots(names: readonly string[]) {
  describe.each(names)('%s', (name) => {
    const { line, own, fewest = own } = CLASSICAL[name] as (typeof CLASSICAL)[string];

    for (const thickness of Object.values(ROPE_THICKNESS)) {
      it(`stays tied when tightened twice at ${thickness} cm`, () => {
        const tying = startTying(thickness);
        wrapAlong(tying, line);
        const before = howTied(tying.scene, cylinder);
        expect(crossingsAtStart(tying)).toEqual(storedCrossings(tying));
        expect(before.crossings).toBe(own);
        tighten(tying, 5000, EACH);
        expect(isStillTied(howTied(tying.scene, cylinder), before, fewest)).toBe(true);
        expect(crossingsAtStart(tying)).toEqual(storedCrossings(tying));
        // Pressing again must not undo it either.
        tighten(tying, 5000, EACH);
        expect(isStillTied(howTied(tying.scene, cylinder), before, fewest)).toBe(true);
        // The steps alone give the same ropes.
        const { lines } = solveTie(tying.tie, cylinder, new Map());
        expect(lines.map((l) => l.points)).toEqual(copy(tying));
      });
    }
  });
}
