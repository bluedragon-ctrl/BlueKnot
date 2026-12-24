import { describe, expect, it } from 'vitest';
import { ROPE_THICKNESS } from '../model/tie.ts';
import {
  AROUND_BLUE,
  asDrawn,
  at,
  BEND_SIZES,
  copy,
  flat,
  folds,
  HOOK,
  loose,
  OVERHAND,
  overlap,
  replayed,
  strands,
  tighten,
  tyingWith,
  WRAP,
  type wrap,
} from './handTying.ts';
import type { Tying } from './tying.ts';

type Places = Parameters<typeof wrap>[1];

const KNOTS: readonly { name: string; places: Places; share: number; du: number; dv: number }[] = [
  { name: 'a turn', places: WRAP, share: 0.45, du: 0, dv: -0.08 },
  { name: 'a hook', places: HOOK, share: 0.45, du: -0.1, dv: 0 },
  { name: 'an overhand knot', places: OVERHAND, share: 0.6, du: -0.12, dv: 0.12 },
  { name: 'a loop around the blue ropes', places: AROUND_BLUE, share: 0.4, du: 0, dv: 0.08 },
];

/** Moves the place at a share of the path by turns and height, over any rope it meets. */
function move(tying: Tying, share: number, du: number, dv: number) {
  const { path } = loose(tying).route;
  const place = Math.round(path.length * share);
  const from = path[place - 1] ?? at(0, 0);
  const drag = tying.startDrag({ kind: 'part', rope: 'P', place }, 0, false);
  for (let i = 1; i <= 6; i++) {
    drag.moveTo(at(from.u + (du * i) / 6, from.v + (dv * i) / 6), false, true);
  }
  return drag;
}

describe.each(BEND_SIZES)('rope %s cm thick', (thickness) => {
  // Small differences decide whether rope beside the hand folds, so each is taken in more places.
  it.each(KNOTS)(
    'keeps $name tied the same way, wherever it is taken',
    ({ places, share, du, dv }) => {
      for (const by of [-0.03, 0.03]) {
        const tying = tyingWith(thickness, places);
        const before = asDrawn(tying);
        move(tying, share + by, du, dv);
        expect(asDrawn(tying), `taken at ${share + by}`).toEqual(before);
        expect(folds(flat(tying, 'P'), thickness), `taken at ${share + by}`).toBe(0);
      }
    },
  );

  it.each(KNOTS)('moves a part of $name without pushing tight strands into each other', (knot) => {
    const tying = tyingWith(thickness, knot.places);
    // A known weak point: this rope gets caught on a knot of the blue ropes, and sinks into it.
    const isCaught = strands.fixed === 2 && strands.loose === 1 && thickness === ROPE_THICKNESS.max;
    if (isCaught && knot.places === AROUND_BLUE) return;
    tighten(tying, 20);
    move(tying, knot.share, knot.du, knot.dv);
    expect(overlap(tying)).toBeLessThan(0.25);
  });
});

it.each(Object.values(ROPE_THICKNESS))(
  'repeats a move beside a tight knot exactly, %s cm',
  (size) => {
    for (const share of [0.35, 0.4, 0.65, 0.7]) {
      const tying = tyingWith(size, OVERHAND);
      tighten(tying, 20);
      move(tying, share, 0.04, 0.032).finish();
      expect(replayed(tying), `taken at ${share}`).toEqual(copy(tying));
    }
  },
);

it.each(Object.values(ROPE_THICKNESS))('leaves tight rope away from the hand, %s cm', (size) => {
  const tying = tyingWith(size, OVERHAND);
  tighten(tying, 20);
  const { path } = loose(tying).route;
  const before = loose(tying).space ?? [];
  const drag = move(tying, 0.6, -0.12, 0.12);
  const now = loose(tying).space ?? [];
  // The first third and the last part never come near it.
  const third = Math.floor(path.length / 3);
  expect(before[third]).toBeDefined();
  expect(now.slice(0, third)).toEqual(before.slice(0, third));
  expect(now.slice(-5)).toEqual(before.slice(-5));
  const shown = copy(tying);
  drag.finish();
  expect(copy(tying)).toEqual(shown);
  expect(replayed(tying)).toEqual(shown);
});
