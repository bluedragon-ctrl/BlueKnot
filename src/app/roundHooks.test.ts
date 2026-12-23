import { describe, expect, it } from 'vitest';
import { BEND_SIZES, crossings, folds, HITCH, HOOK, tighten, tyingWith } from './handTying.ts';

const summary = (list: string[]) => [...list].sort();

describe.each(BEND_SIZES)('at %s cm rope thickness', (thickness) => {
  it.each([
    ['hook', HOOK],
    ['hitch', HITCH],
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
      for (const line of tying.scene.lines) expect(folds(line, thickness)).toBe(0);
    }
  });
});
