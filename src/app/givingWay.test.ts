import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../model/geometry.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import {
  at,
  closest,
  copy,
  crossings,
  cylinder,
  flat,
  HOOK,
  loose,
  reach,
  START,
  sectionPoints,
  spare,
  strands,
  TOUCHING,
  tighten,
  toPoints,
  tyingWith,
  upper,
  type wrap,
} from './handTying.ts';
import type { Tying } from './tying.ts';

type Places = Parameters<typeof wrap>[1];
/** Around the right blue rope only, turning back between the two. */
const BETWEEN: Places = [
  START,
  [0.1, 0.7],
  [-0.013, 0.7],
  [-0.013, 0.53, true],
  [0.15, 0.53, true],
  [0.2, 0.5],
];
/** Around the left blue rope only, but over the right one both times. */
const LEFT_ONLY: Places = [
  ...HOOK.slice(0, 3),
  [-0.12, 0.57, true],
  [-0.0025, 0.57, true],
  [0.15, 0.57],
  [0.2, 0.5],
];

const middleOf = (tying: Tying, rope: string) => {
  const points = sectionPoints(tying, rope);
  return points[Math.round((points.length - 1) / 2)] as Vec3;
};

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  const make = (places: Places) => tyingWith(thickness, places);
  const replay = (tying: Tying) => {
    tying.setThickness(thickness === 1 ? 0.6 : 1);
    tying.setThickness(thickness);
  };

  it('opens the hooked section until it is taut', () => {
    const tying = make(HOOK);
    const before = crossings(tying);
    const closed = reach(tying, 'L');
    expect(tighten(tying).tight).toBe(true);
    expect(crossings(tying)).toEqual(before);
    expect(reach(tying, 'L')).toBeGreaterThan(closed + 4);
    const left = [spare(tying, 'L'), spare(tying, 'R')];
    expect(Math.min(...left)).toBeLessThan(0.05);
    expect(Math.min(...left)).toBeGreaterThan(-0.01);
    // It is a result of tightening, not a pull.
    expect(tying.scene.network.pulls).toEqual([]);
    for (const line of tying.scene.lines) {
      for (const p of toPoints(line)) {
        expect(cylinder.distance(p)).toBeGreaterThan(thickness / 2 - 1e-6);
      }
    }
  });

  it('pushes the neighbour aside, and leaves other sections alone', () => {
    const start = make(HOOK);
    const tying = make(HOOK);
    tighten(tying);
    const [left, right] = ['L', 'R'].map((rope) => sectionPoints(tying, rope)) as [Vec3[], Vec3[]];
    expect(closest(left, right)).toBeGreaterThan(strands.fixed * thickness * 0.94);
    for (const rope of ['L', 'R']) {
      const { first, last } = upper(flat(tying, rope));
      const [was, now] = [flat(start, rope).points, flat(tying, rope).points];
      expect(now.slice(0, first * 3 + 3)).toEqual(was.slice(0, first * 3 + 3));
      expect(now.slice(last * 3)).toEqual(was.slice(last * 3));
    }
  });

  it('opens more the longer it is tightened', () => {
    const tying = make(HOOK);
    const widths: number[] = [];
    for (let i = 0; i < 6; i++) {
      tighten(tying, 15);
      widths.push(reach(tying, 'L'));
    }
    widths.slice(1).forEach((width, i) => {
      // Once taut, the last shift along the rope can move it a little.
      expect(width).toBeGreaterThan((widths[i] as number) - 0.3);
    });
    expect(widths.at(-1)).toBeGreaterThan((widths[0] as number) + 4);
  });

  it('parts two ropes that touch, hooked around the nearer one', () => {
    const tying = make(BETWEEN);
    expect(crossings(tying)).toEqual(['R over', 'R under']);
    const left = flat(tying, 'L').points;
    tighten(tying);
    expect(crossings(tying)).toEqual(['R over', 'R under']);
    expect(spare(tying, 'R')).toBeLessThan(0.05);
    expect(flat(tying, 'L').points.length).toBe(left.length);
    // Room for the red rope between the two, where it turns back.
    const middle = (rope: string) => reach(tying, rope);
    expect(middle('R') - middle('L')).toBeGreaterThan(2 * TOUCHING * thickness);
  });

  it('pulls only what it is hooked on, which pushes the other rope', () => {
    const tying = make(LEFT_ONLY);
    const before = crossings(tying);
    expect(before).toEqual(['R over', 'L over', 'L under', 'R over']);
    tighten(tying);
    expect(crossings(tying).filter((c) => c.startsWith('L'))).toEqual(['L over', 'L under']);
    expect(reach(tying, 'L')).toBeGreaterThan(1);
    const [left, right] = ['L', 'R'].map((rope) => sectionPoints(tying, rope)) as [Vec3[], Vec3[]];
    expect(closest(left, right)).toBeGreaterThan(strands.fixed * thickness * 0.94);
  });

  it('does not jump on release, and replay gives the same', () => {
    const tying = make(HOOK);
    const tightening = tying.startTightening('P');
    for (let i = 0; i < 40; i++) tightening.advance(0.4);
    for (let i = 0; i < 100; i++) tightening.advance(0.4);
    const shown = copy(tying);
    tightening.finish();
    expect(copy(tying)).toEqual(shown);
    replay(tying);
    expect(copy(tying)).toEqual(shown);
  });

  it('keeps a place that the user pulled', () => {
    const tying = make(HOOK);
    const drag = tying.startDrag({ kind: 'section', rope: 'R', between: ['k1', 'k2'] }, 0.5, false);
    drag.moveTo(at(0.04, 0.625));
    drag.finish();
    const held = middleOf(tying, 'R');
    tighten(tying);
    expect(middleOf(tying, 'R')).toEqual(held);
    const shown = copy(tying);
    replay(tying);
    expect(copy(tying)).toEqual(shown);
  });

  it('can still be pulled directly afterwards', () => {
    const tying = make(HOOK);
    tighten(tying);
    const { route } = loose(tying);
    const left = flat(tying, 'L').points;
    const drag = tying.startDrag({ kind: 'section', rope: 'R', between: ['k1', 'k2'] }, 0.5, false);
    const state = drag.moveTo(at(0.055, 0.625));
    expect(state.settled).toBe(true);
    const shown = copy(tying);
    drag.finish();
    expect(copy(tying)).toEqual(shown);
    expect(reach(tying, 'R')).toBeGreaterThan(4.5);
    // The red rope and the other blue one stay.
    expect(loose(tying).route).toEqual(route);
    expect(flat(tying, 'L').points).toEqual(left);
  });
});
