import { describe, expect, it } from 'vitest';
import type { SurfacePosition } from '../model/geometry.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { pathLength } from '../solver/layRopes.ts';
import {
  at,
  copy,
  crossings,
  flat,
  HOOK,
  loose,
  overlap,
  reach,
  replayed,
  ropeUsed,
  spare,
  tighten,
  tyingWith,
  upper,
  type wrap,
} from './handTying.ts';
import type { Drag, DragState, Tying } from './tying.ts';

type Places = Parameters<typeof wrap>[1];
/** Hooked around both blue ropes, ending close to them. */
const NEAR_END: Places = [...HOOK.slice(0, 5), [0.06, 0.45]];
describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  const make = (places: Places) => tyingWith(thickness, places);

  /** Drags the end to the right, one picture at a time, and waits there for the ropes to follow. */
  const dragOn = (tying: Tying, distance: number) => {
    const drag = tying.startDrag({ kind: 'end', rope: 'P' }, 1, false);
    const { u, v } = loose(tying).route.path.at(-1) as SurfacePosition;
    const count = Math.ceil(distance / 0.25);
    let state: DragState | undefined;
    for (let i = 1; i <= count + 300; i++) {
      state = drag.moveTo(at(u + (Math.min(i, count) * 0.25) / 94.25, v));
      if (i >= count && !state.wrap?.following) break;
    }
    return { drag, state };
  };
  /** Rope the tightest blue strand has left. The line between two strands can be a lot shorter. */
  const leastSpare = (tying: Tying) => {
    const strands = (tying.scene.network.openings ?? [])
      .filter((o) => o.between[0] === 'k1')
      .flatMap(({ rope, space = [] }) =>
        space.map((p) => upper(flat(tying, rope)).length - pathLength(p, 0, p.length / 3 - 1)),
      );
    return Math.min(...strands);
  };
  const expectReplay = (tying: Tying, drag: Drag) => {
    const shown = copy(tying);
    drag.finish();
    expect(copy(tying)).toEqual(shown);
    expect(replayed(tying)).toEqual(shown);
  };

  it('pulls the blue ropes open by the end of a hooked rope, without laying more', () => {
    const tying = make(NEAR_END);
    const before = crossings(tying);
    // Far enough to be hooked on the blue ropes, but not to open them all the way.
    for (let i = 0; i < 50 && spare(tying, 'L') > 3.3; i++) tighten(tying, 1);
    const [open, used] = [reach(tying, 'L'), ropeUsed(tying)];
    expect(spare(tying, 'L')).toBeGreaterThan(1);
    const { drag, state } = dragOn(tying, 4);
    expect(state?.wrap?.pulling).toBe(true);
    expect(reach(tying, 'L')).toBeGreaterThan(open + 0.3);
    expect(ropeUsed(tying)).toBeLessThan(used + 0.5);
    expect(crossings(tying).sort()).toEqual([...before].sort());
    expect(overlap(tying)).toBeLessThan(0.25);
    expectReplay(tying, drag);
  });

  it('keeps strands apart and crossings in order after little tightening, in other sizes too', () => {
    const tying = make(NEAR_END);
    // Thick rope is hardly shorter at first, as it has to make room.
    tighten(tying, 4);
    const before = [...crossings(tying)].sort();
    const { drag } = dragOn(tying, 4);
    expect(crossings(tying).sort()).toEqual(before);
    expect(overlap(tying)).toBeLessThan(0.25);
    expectReplay(tying, drag);
    for (const other of Object.values(ROPE_THICKNESS)) {
      tying.setThickness(other);
      expect(crossings(tying).sort(), `in ${other} cm`).toEqual(before);
      expect(overlap(tying), `in ${other} cm`).toBeLessThan(0.25);
    }
  });

  it('keeps the strands apart in each picture while the end swings round', () => {
    const tying = make(NEAR_END);
    tighten(tying, 4);
    const drag = tying.startDrag({ kind: 'end', rope: 'P' }, 1, false);
    const { u, v } = loose(tying).route.path.at(-1) as SurfacePosition;
    let pulled = 0;
    for (let i = 1; i <= 12; i++) {
      const state = drag.moveTo(at(u + (i * 0.18) / 94.25, v + (i * 0.18) / 80));
      if (!state.wrap?.pulling) break;
      pulled = i;
      expect(overlap(tying), `picture ${i}`).toBeLessThan(0.1);
    }
    expect(pulled).toBeGreaterThan(2);
    expectReplay(tying, drag);
  });

  it('lays more rope in the same drag once the blue ropes are stretched', () => {
    const tying = make(NEAR_END);
    for (let i = 0; i < 50 && spare(tying, 'L') > 3.3; i++) tighten(tying, 1);
    const [open, used] = [reach(tying, 'L'), ropeUsed(tying)];
    const { drag, state } = dragOn(tying, 22);
    expect(state?.wrap?.pulling).toBe(false);
    expect(leastSpare(tying)).toBeLessThan(0.3);
    expect(reach(tying, 'L')).toBeGreaterThan(open + 1);
    expect(ropeUsed(tying)).toBeGreaterThan(used + 5);
    expectReplay(tying, drag);
  });

  it('leaves the blue ropes alone when a pin holds the rope behind the hook', () => {
    const tying = make([...HOOK.slice(0, 5), [0.12, 0.45]]);
    for (let i = 0; i < 50 && spare(tying, 'L') > 3.3; i++) tighten(tying, 1);
    const { path } = loose(tying).route;
    tying.togglePin('P', path.findLastIndex((p) => p.u - Math.floor(p.u + 0.5) < 0.08) + 1);
    const open = reach(tying, 'L');
    const { drag } = dragOn(tying, 5);
    expect(reach(tying, 'L')).toBeCloseTo(open, 6);
    expectReplay(tying, drag);
  });

  it('lays more rope when the end of a tight rope is dragged on', () => {
    const tying = make(NEAR_END);
    const before = crossings(tying);
    tighten(tying);
    const used = ropeUsed(tying);
    const { drag } = dragOn(tying, 22);
    expect(ropeUsed(tying)).toBeGreaterThan(used + 5);
    // Thin blue ropes can roll over each other and swap sides, so their order may change.
    expect(crossings(tying).sort()).toEqual([...before].sort());
    expectReplay(tying, drag);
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
