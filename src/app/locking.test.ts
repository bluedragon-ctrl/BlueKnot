import { describe, expect, it } from 'vitest';
import type { SurfacePosition } from '../model/geometry.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { distanceBetween } from '../solver/route.ts';
import {
  at,
  CLASSICAL,
  copy,
  crossings,
  cylinder,
  HOOK,
  loose,
  OVERHAND,
  overlap,
  replayed,
  startTying,
  tighten,
  tyingWith,
  WRAP,
  wrapAlong,
} from './handTying.ts';
import { pathOf, pinsOf } from './pinHands.ts';
import type { Tying } from './tying.ts';

const only = (tying: Tying) => {
  const knots = tying.knots('P');
  expect(knots).toHaveLength(1);
  return knots[0] as (typeof knots)[number];
};
/** All places that a lock holds. */
const lockedPlaces = (tying: Tying) =>
  pinsOf(tying)
    .filter((pin) => pin.lock)
    .map(({ from, to }) => pathOf(tying).slice(from - 1, to));
function expectStill(now: SurfacePosition[][], before: SurfacePosition[][], most: number) {
  expect(now).toHaveLength(before.length);
  now.forEach((stretch, i) => {
    const old = before[i] as SurfacePosition[];
    for (const p of [stretch[0], stretch.at(-1)] as SurfacePosition[]) {
      expect(Math.min(...old.map((q) => distanceBetween(cylinder, p, q)))).toBeLessThan(most);
    }
  });
}
function expectReplay(tying: Tying) {
  expect(replayed(tying)).toEqual(copy(tying));
}

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  it('finds each classical knot, and no knot in rope that only lies on top', () => {
    for (const [name, { line }] of Object.entries(CLASSICAL)) {
      const tying = startTying(thickness);
      wrapAlong(tying, line);
      const knots = tying.knots('P');
      // A big loop drawn around the blue ropes can count on its own until the knot is tight.
      expect(knots.length, name).toBeGreaterThan(0);
      expect(knots.length, name).toBeLessThan(3);
    }
    expect(tyingWith(thickness, WRAP).knots('P')).toEqual([]);
    expect(startTying(thickness).knots('P')).toEqual([]);
    expect(tyingWith(thickness, HOOK).knots('P')).toHaveLength(1);
  });

  it('keeps a loose knot as it is when tightening, until it is unlocked', () => {
    const tying = tyingWith(thickness, OVERHAND);
    tying.toggleLock('P', only(tying));
    expect(only(tying).lock).toBeDefined();
    const before = lockedPlaces(tying);
    const order = crossings(tying);
    tighten(tying);
    expectStill(lockedPlaces(tying), before, 1e-6);
    expect(crossings(tying)).toEqual(order);
    expectReplay(tying);

    const length = pathOf(tying).length;
    tying.toggleLock('P', only(tying));
    expect(only(tying).lock).toBeUndefined();
    expect(pinsOf(tying)).toEqual([]);
    expect(pathOf(tying)).toHaveLength(length);
  });

  it('stays in place when rope beside it is moved, however close', () => {
    const tying = tyingWith(thickness, OVERHAND);
    tighten(tying);
    tying.toggleLock('P', only(tying));
    const locked = pinsOf(tying);
    const before = lockedPlaces(tying);
    const { from } = locked[0] as { from: number };
    const { to } = locked.at(-1) as { to: number };
    const deep = overlap(tying);
    for (const place of [from - 1, from - 4, from - 10, to + 1, to + 4, to + 10]) {
      const held = pathOf(tying)[place - 1];
      if (!held || place >= pathOf(tying).length) continue;
      const drag = tying.startDrag({ kind: 'part', rope: 'P', place }, 0, false);
      for (let i = 1; i <= 8; i++) drag.moveTo(at(held.u + i * 0.005, held.v + i * 0.004));
      expectStill(lockedPlaces(tying), before, 1e-6);
      expect(overlap(tying), `at ${place} beside ${from} to ${to}`).toBeLessThan(deep + 0.1);
      drag.cancel();
    }
    // Once for good, where the hand is closest.
    const held = pathOf(tying)[from - 2] as SurfacePosition;
    const drag = tying.startDrag({ kind: 'part', rope: 'P', place: from - 1 }, 0, false);
    for (let i = 1; i <= 8; i++) drag.moveTo(at(held.u + i * 0.005, held.v + i * 0.004));
    drag.finish();
    expectStill(lockedPlaces(tying), before, 1e-6);
    expectReplay(tying);
  });

  it('cannot be moved by its own rope', () => {
    const tying = tyingWith(thickness, OVERHAND);
    tying.toggleLock('P', only(tying));
    const before = copy(tying);
    const { from, to } = pinsOf(tying)[0] as { from: number; to: number };
    const place = Math.round((from + to) / 2);
    const drag = tying.startDrag({ kind: 'part', rope: 'P', place }, 0, false);
    expect(drag.moveTo(at(0.5, 0.5)).locked).toBe(true);
    drag.finish();
    expect(copy(tying)).toEqual(before);
  });

  it('stays locked while more rope is laid, and opens when it is undone', () => {
    const tying = tyingWith(thickness, OVERHAND);
    tighten(tying);
    tying.toggleLock('P', only(tying));
    const before = lockedPlaces(tying);
    const end = loose(tying).route.path.at(-1) as SurfacePosition;
    const drag = tying.startDrag({ kind: 'end', rope: 'P' }, 1, false);
    for (let i = 1; i <= 20; i++) drag.moveTo(at(end.u + i * 0.01, end.v - i * 0.005));
    drag.finish();
    expectStill(lockedPlaces(tying), before, 1e-6);
    expectReplay(tying);

    const back = tying.startDrag({ kind: 'end', rope: 'P' }, 1, false);
    for (const place of [...pathOf(tying)].reverse()) back.moveTo(place);
    back.finish();
    expect(pinsOf(tying)).toEqual([]);
    expect(tying.knots('P')).toEqual([]);
    expectReplay(tying);
  });
});
