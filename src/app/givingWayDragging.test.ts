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
  ropeUsed,
  spare,
  tighten,
  tyingWith,
  type wrap,
} from './handTying.ts';
import type { Tying } from './tying.ts';

type Places = Parameters<typeof wrap>[1];
/** Hooked around both blue ropes, with an end that leaves the hook room to pull. */
const NEAR_END: Places = [...HOOK.slice(0, 5), [0.06, 0.45]];
describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  const make = (places: Places) => tyingWith(thickness, places);
  const replay = (tying: Tying) => {
    tying.setThickness(thickness === 1 ? 0.6 : 1);
    tying.setThickness(thickness);
  };

  it('pulls the section by the end of a hooked rope, then lays more rope', () => {
    const tying = make(NEAR_END);
    const before = crossings(tying);
    // Far enough to touch the blue ropes, but not to open them all the way.
    for (let i = 0; i < 50 && spare(tying, 'L') > 3.7; i++) tighten(tying, 2);
    const [open, used] = [reach(tying, 'L'), ropeUsed(tying)];
    expect(spare(tying, 'L')).toBeGreaterThan(1);

    const drag = tying.startDrag({ kind: 'end', rope: 'P' }, 1, false);
    let first = drag.moveTo(at(0.06, 0.45));
    // Far enough that any slack left in the red rope is gone, and the blue ones have to open.
    for (let i = 1; i <= 15; i++) first = drag.moveTo(at(0.06 + i * 0.002, 0.45));
    expect(first.wrap?.pulling).toBe(true);
    expect(reach(tying, 'L')).toBeGreaterThan(open + 0.2);
    // The rope does not get longer while it pulls.
    expect(ropeUsed(tying)).toBeLessThan(used + 0.5);

    let last = first;
    for (let i = 16; i <= 60; i++) last = drag.moveTo(at(0.06 + i * 0.004, 0.45));
    expect(last.wrap?.pulling).toBe(false);
    expect(Math.min(spare(tying, 'L'), spare(tying, 'R'))).toBeLessThan(0.1);
    expect(ropeUsed(tying)).toBeGreaterThan(used + 5);
    expect(crossings(tying)).toEqual(before);

    const shown = copy(tying);
    drag.finish();
    expect(copy(tying)).toEqual(shown);
    replay(tying);
    expect(copy(tying)).toEqual(shown);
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
    replay(tying);
    expect(copy(tying)).toEqual(shown);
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
