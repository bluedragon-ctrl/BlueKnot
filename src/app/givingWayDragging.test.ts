import { describe, expect, it } from 'vitest';
import { ROPE_THICKNESS } from '../model/tie.ts';
import {
  at,
  copy,
  crossings,
  flat,
  HOOK,
  loose,
  reach,
  replayed,
  ropeUsed,
  tighten,
  tyingWith,
  type wrap,
} from './handTying.ts';

type Places = Parameters<typeof wrap>[1];
/** Hooked around both blue ropes, ending close to them. */
const NEAR_END: Places = [...HOOK.slice(0, 5), [0.06, 0.45]];
describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  const make = (places: Places) => tyingWith(thickness, places);

  it('lays more rope when the end of a hooked rope is dragged on, and pulls nothing', () => {
    const tying = make(NEAR_END);
    const before = crossings(tying);
    tighten(tying);
    const [open, used] = [reach(tying, 'L'), ropeUsed(tying)];
    const drag = tying.startDrag({ kind: 'end', rope: 'P' }, 1, false);
    for (let i = 1; i <= 60; i++) drag.moveTo(at(0.06 + i * 0.004, 0.45));
    expect(reach(tying, 'L')).toBeCloseTo(open, 6);
    expect(ropeUsed(tying)).toBeGreaterThan(used + 5);
    // Thin blue ropes can roll over each other and swap sides, so their order may change.
    expect(crossings(tying).sort()).toEqual([...before].sort());
    const shown = copy(tying);
    drag.finish();
    expect(copy(tying)).toEqual(shown);
    expect(replayed(tying)).toEqual(shown);
  });

  it('closes the section when the hook is dragged back', () => {
    const tying = make(HOOK);
    const closed = flat(tying, 'L').points;
    tighten(tying);
    // Back along the rope, around the hook, to where it started.
    const { path } = loose(tying).route;
    const drag = tying.startDrag({ kind: 'end', rope: 'P' }, 1, false);
    for (const place of [...path].reverse()) drag.moveTo(place);
    drag.moveTo(at(0.1, 0.75));
    expect(crossings(tying)).toEqual([]);
    expect(flat(tying, 'L').points).toEqual(closed);
    const shown = copy(tying);
    drag.finish();
    expect(copy(tying)).toEqual(shown);
    expect(replayed(tying)).toEqual(shown);
  });

  it('keeps under close to the end when a tightened rope is taken again', () => {
    for (const end of [0.02, 0.03, 0.045]) {
      const tying = make([...HOOK.slice(0, 5), [end, 0.42, true]]);
      const sides = () => crossings(tying).filter((c, i, all) => c !== all[i - 1]);
      expect(sides()).toEqual(['R over', 'L over', 'L under', 'R under']);
      tighten(tying, 32);
      expect(sides()).toEqual(['R over', 'L over', 'L under', 'R under']);
      const drag = tying.startDrag({ kind: 'end', rope: 'P' }, 1, false);
      drag.moveTo(at(end + 0.004, 0.42));
      expect(sides()).toEqual(['R over', 'L over', 'L under', 'R under']);
    }
  });
});
