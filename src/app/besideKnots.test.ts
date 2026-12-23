import { describe, expect, it } from 'vitest';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { inspectRopes } from '../solver/inspect.ts';
import {
  crossings,
  cylinder,
  line,
  START,
  startTying,
  tighten,
  toPoints,
  tyingWith,
  type wrap,
} from './handTying.ts';

type Places = Parameters<typeof wrap>[1];

/** At a slant under both blue ropes. Tightening pulls the red rope up against the first knot. */
const SLANTS: Record<string, Places> = {
  'coming down': [START, [0.1, 0.8], [0.08, 0.735], [-0.08, 0.515, true], [-0.15, 0.45]],
  'coming up': [START, [0.1, 0.5], [0.1, 0.52], [-0.08, 0.7, true], [-0.15, 0.8]],
};
const cases = Object.keys(SLANTS).flatMap((slant) =>
  [ROPE_THICKNESS.min, 0.6, ROPE_THICKNESS.mid, ROPE_THICKNESS.max].map((thickness) => ({
    slant,
    thickness,
  })),
);

describe.each(cases)('a rope $slant under blue ropes, $thickness cm thick', (one) => {
  const { slant, thickness } = one;
  const tying = tyingWith(thickness, SLANTS[slant] as Places);
  const before = crossings(tying);
  tighten(tying);

  it('stays under them', () => {
    expect(before).toEqual(['R under', 'L under']);
    expect(crossings(tying)).toEqual(before);
  });

  it('lifts them by about one strand, also beside the knot', () => {
    for (const rope of ['L', 'R']) {
      const highest = Math.max(...toPoints(line(tying, rope)).map((p) => cylinder.distance(p)));
      expect(highest - thickness / 2).toBeLessThan(1.3 * thickness);
    }
  });

  it('does not cut into them', () => {
    const { overlaps, wrongOrder } = inspectRopes(tying.scene.network, tying.scene.lines, cylinder);
    expect(wrongOrder).toEqual([]);
    const own = overlaps.filter(({ between }) => !between.some((name) => name.startsWith('k')));
    // A blue rope is tied down at the knot, and its points are about 1 cm apart. With the thinnest
    // rope it cannot rise fast enough right beside the knot, which leaves about 1 mm.
    const most = thickness === ROPE_THICKNESS.min ? 0.3 : 0.1;
    expect(Math.max(0, ...own.map(({ depth }) => depth))).toBeLessThan(most);
  });
});

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  it('going over a knot, where nothing fits underneath, is not reported as wrong', () => {
    const tying = startTying(thickness);
    const held = tying.startDrag({ kind: 'end', rope: 'P' }, 1, false);
    let blocked = false;
    for (let i = 1; i <= 60; i++) {
      const u = 0.1 - (0.25 * i) / 60;
      const state = held.moveTo({ part: 'body', u: u - Math.floor(u), v: 0.75 }, true);
      blocked ||= state.wrap?.blocked ?? false;
    }
    held.finish();
    expect(blocked).toBe(true);
    expect(crossings(tying)).toEqual(['R under', 'L under']);
    const { wrongOrder } = inspectRopes(tying.scene.network, tying.scene.lines, cylinder);
    expect(wrongOrder).toEqual([]);
  });
});
