import { describe, expect, it } from 'vitest';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { distanceBetween } from '../solver/route.ts';
import {
  at,
  copy,
  crossings,
  cylinder,
  flat,
  folds,
  loose,
  OVERHAND,
  ropeUsed,
  START,
  tighten,
  tyingWith,
  type wrap,
} from './handTying.ts';
import type { DragState, Tying } from './tying.ts';

type Places = Parameters<typeof wrap>[1];
type How = 'over' | 'under' | 'stop';

/** Beside the blue ropes, on their right. */
const BESIDE: Places = [START, [0.1, 0.4]];
/** An overhand knot whose last part is not pulled through yet. */
const LOOP: Places = [...OVERHAND.slice(0, 6), [0.05, 0.4], [-0.1, 0.32]];

/** Takes the rope at the place nearest to `from`, and moves it in small steps. */
function takeAt(tying: Tying, u: number, v: number) {
  const { path } = loose(tying).route;
  const away = path.map((p) => distanceBetween(cylinder, p, at(u, v)));
  const place = away.indexOf(Math.min(...away)) + 1;
  const drag = tying.startDrag({ kind: 'part', rope: 'P', place }, 0, false);
  let from = [u, v] as const;
  return {
    drag,
    to(nextU: number, nextV: number, how: How = 'over', moves = 12) {
      let state: DragState | undefined;
      for (let i = 1; i <= moves; i++) {
        const t = i / moves;
        const next = at(from[0] + (nextU - from[0]) * t, from[1] + (nextV - from[1]) * t);
        state = drag.moveTo(next, how === 'under', how === 'stop');
      }
      from = [nextU, nextV];
      return state as DragState;
    },
  };
}

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  it.each(['over', 'under'] as const)('pulls a loop %s both blue ropes and back', (how) => {
    const tying = tyingWith(thickness, BESIDE);
    const { drag, to } = takeAt(tying, 0.1, 0.63);
    const state = to(-0.13, 0.63, how);
    expect(state.part).toMatchObject({ stopped: false, meeting: how, blocked: false });
    expect(crossings(tying).sort()).toEqual([`L ${how}`, `L ${how}`, `R ${how}`, `R ${how}`]);
    expect(folds(flat(tying, 'P'), thickness)).toBe(0);
    const shown = copy(tying);
    drag.finish();
    expect(copy(tying)).toEqual(shown);
    tying.setThickness(thickness === 1 ? 0.6 : 1);
    tying.setThickness(thickness);
    expect(copy(tying)).toEqual(shown);
    const back = takeAt(tying, -0.13, 0.63);
    back.to(0.12, 0.63);
    expect(crossings(tying)).toEqual([]);
  });

  it('keeps the choice at each rope when Shift changes', () => {
    const tying = tyingWith(thickness, BESIDE);
    // Pull the left blue rope away first, so that there is room between the two.
    const between = ['k1', 'k2'] as const;
    const pull = tying.startDrag({ kind: 'section', rope: 'L', between }, 0.5, false);
    pull.moveTo(at(-0.09, 0.63));
    pull.finish();
    const { drag, to } = takeAt(tying, 0.1, 0.63);
    to(-0.03, 0.63, 'over');
    expect(crossings(tying)).toEqual(['R over', 'R over']);
    to(-0.17, 0.63, 'under');
    const both = ['L under', 'L under', 'R over', 'R over'];
    expect(crossings(tying).sort()).toEqual(both);
    // Ropes that were crossed stay crossed when it should stop at others from now on.
    to(-0.17, 0.63, 'stop', 1);
    expect(crossings(tying).sort()).toEqual(both);
    const shown = copy(tying);
    drag.finish();
    expect(copy(tying)).toEqual(shown);
  });

  it('never hooks a rope by passing close to a knot', () => {
    for (const v of [0.54, 0.57, 0.6, 0.7, 0.73]) {
      const tying = tyingWith(thickness, BESIDE);
      takeAt(tying, 0.1, v).to(-0.13, v, 'under');
      for (const rope of ['L', 'R']) {
        const own = crossings(tying).filter((c) => c.startsWith(rope));
        expect(new Set(own).size, `${rope} at ${v}`).toBeLessThanOrEqual(1);
      }
    }
  });

  /** A slipped overhand knot: a loop of the last part, pulled under and then over. */
  const slipped = () => {
    const tying = tyingWith(thickness, LOOP);
    const { drag, to } = takeAt(tying, 0.07, 0.52);
    to(0.27, 0.53, 'under');
    to(0.52, 0.56, 'over');
    drag.finish();
    return tying;
  };
  /** Furthest the rope reaches to the right, in turns. */
  const reach = (tying: Tying) =>
    Math.max(...loose(tying).route.path.map(({ u }) => (u > 0.8 ? u - 1 : u)));
  const own = (tying: Tying) =>
    crossings(tying)
      .filter((c) => c.startsWith('P'))
      .sort();
  const KNOT = ['P over', 'P over', 'P over', 'P under', 'P under'];

  it('holds a slipped overhand knot when tightened, with its loop', () => {
    const tying = slipped();
    expect(own(tying)).toEqual(KNOT);
    const before = reach(tying);
    expect(before).toBeGreaterThan(0.5);
    expect(tighten(tying).amount).toBeGreaterThan(20);
    expect(own(tying)).toEqual(KNOT);
    expect(reach(tying)).toBeCloseTo(before, 2);
    // Pressing again changes nothing about it either.
    tighten(tying);
    expect(own(tying)).toEqual(KNOT);
    expect(reach(tying)).toBeCloseTo(before, 2);
    const shown = copy(tying);
    tying.setThickness(thickness === 1 ? 0.6 : 1);
    tying.setThickness(thickness);
    copy(tying).forEach((points, i) => {
      expect(points.length).toBe(shown[i]?.length);
      const away = points.map((x, k) => Math.abs(x - (shown[i]?.[k] ?? 0)));
      expect(Math.max(...away)).toBeLessThan(1e-9);
    });
  });

  it.each([0.48, 0.5, 0.52])('tells both sides of a small loop apart, pulled at %s', (v) => {
    // Its two sides meet just below, so they are close together along the rope.
    const tying = tyingWith(thickness, [
      START,
      [0.1, 0.44],
      [0.155, 0.4],
      [0.26, 0.44],
      [0.26, 0.56],
      [0.16, 0.62],
      [0, 0.56],
      [0, 0.3],
    ]);
    const { drag, to } = takeAt(tying, 0, v);
    to(0.18, v + 0.01, 'under');
    to(0.4, v + 0.01, 'over');
    expect(own(tying)).toEqual(KNOT);
    const shown = copy(tying);
    drag.finish();
    expect(copy(tying)).toEqual(shown);
    tighten(tying);
    expect(own(tying)).toEqual(KNOT);
  });

  it('opens a slipped knot when its loop is pulled out by hand', () => {
    const tying = slipped();
    const { drag, to } = takeAt(tying, 0.52, 0.56);
    to(0.27, 0.53, 'over', 20);
    expect(own(tying)).toEqual(['P over', 'P under', 'P under']);
    expect(folds(flat(tying, 'P'), thickness)).toBe(0);
    drag.finish();
    // Nothing holds the loop any more, so it slides out.
    tighten(tying);
    expect(own(tying).length).toBeLessThan(3);
  });

  it('picks up rope when a held loop moves back, instead of folding it', () => {
    const tying = tyingWith(thickness, BESIDE);
    const straight = ropeUsed(tying);
    const { drag, to } = takeAt(tying, 0.1, 0.63);
    to(0.4, 0.63);
    drag.finish();
    const out = ropeUsed(tying);
    takeAt(tying, 0.4, 0.63).to(0.15, 0.63);
    expect(crossings(tying)).toEqual([]);
    // 0.25 turns are 23.6 cm on each side of the loop.
    expect(ropeUsed(tying)).toBeLessThan(out - 35);
    expect(ropeUsed(tying)).toBeGreaterThan(straight);
  });
});
