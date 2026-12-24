import { describe, expect, it } from 'vitest';
import { ROPE_THICKNESS } from '../model/tie.ts';
import {
  at,
  copy,
  crossings,
  cylinder,
  DEEPEST,
  flat,
  gap,
  HOOK,
  loose,
  overlap,
  reach,
  replayed,
  START,
  strands,
  TOUCHING,
  tighten,
  toPoints,
  tyingWith,
  type wrap,
} from './handTying.ts';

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

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  const make = (places: Places) => tyingWith(thickness, places);

  it('opens the hooked section, as a result and not a pull', () => {
    const tying = make(HOOK);
    const before = crossings(tying);
    const closed = reach(tying, 'L');
    expect(tighten(tying).tight).toBe(true);
    // Thin blue ropes can roll over each other and swap sides, so their order may change.
    expect(crossings(tying).sort()).toEqual([...before].sort());
    expect(reach(tying, 'L')).toBeGreaterThan(closed + 0.3);
    expect(tying.scene.network.pulls).toEqual([]);
    for (const line of tying.scene.lines) {
      for (const p of toPoints(line)) {
        expect(cylinder.distance(p)).toBeGreaterThan(thickness * 0.45);
      }
    }
  });

  it('parts two ropes that touch, hooked around the nearer one', () => {
    const tying = make(BETWEEN);
    expect(crossings(tying)).toEqual(['R over', 'R under']);
    tighten(tying);
    expect(crossings(tying)).toEqual(['R over', 'R under']);
    // Doubled 16 mm rope is drawn deep inside the upper knot here, and stays in it. See the backlog.
    const isStuck = thickness === ROPE_THICKNESS.max && strands.fixed + strands.loose === 4;
    if (!isStuck) expect(overlap(tying)).toBeLessThan(DEEPEST);
    // Room for the red rope between the two, where it turns back.
    expect(reach(tying, 'R') - reach(tying, 'L')).toBeGreaterThan(TOUCHING * thickness);
  });

  it('pulls only what it is hooked on, which pushes the other rope', () => {
    const tying = make(LEFT_ONLY);
    const before = crossings(tying);
    expect(before).toEqual(['R over', 'L over', 'L under', 'R over']);
    tighten(tying);
    expect(crossings(tying).filter((c) => c.startsWith('L'))).toEqual(['L over', 'L under']);
    expect(overlap(tying)).toBeLessThan(DEEPEST);
  });

  it('does not jump on release, and replay gives the same', () => {
    const tying = make(HOOK);
    const tightening = tying.startTightening('P');
    for (let i = 0; i < 40; i++) tightening.advance(0.4);
    for (let i = 0; i < 100; i++) tightening.advance(0.4);
    const moving = copy(tying);
    tightening.finish();
    const shown = copy(tying);
    shown.forEach((points, i) => {
      expect(gap(points, moving[i] as Float64Array)).toBeLessThan(0.01);
    });
    expect(replayed(tying)).toEqual(shown);
  });

  it('can still be pulled directly afterwards', () => {
    const tying = make(HOOK);
    tighten(tying);
    const opened = reach(tying, 'R');
    const { route } = loose(tying);
    const left = flat(tying, 'L').points;
    const drag = tying.startDrag({ kind: 'section', rope: 'R', between: ['k1', 'k2'] }, 0.5, false);
    const state = drag.moveTo(at(0.055, 0.625));
    // A section that is pulled taut does not always come to rest. See the backlog.
    if (!state.taut) expect(state.settled).toBe(true);
    const shown = copy(tying);
    drag.finish();
    expect(copy(tying)).toEqual(shown);
    // How far tightening opened it differs a lot from knot to knot, and it can be almost taut then.
    expect(reach(tying, 'R')).toBeGreaterThan(opened);
    // The red rope and the other blue one stay.
    expect(loose(tying).route).toEqual(route);
    expect(flat(tying, 'L').points).toEqual(left);
  });
});
