import { describe, expect, it } from 'vitest';
import type { SurfacePosition } from '../model/geometry.ts';
import type { Pin } from '../model/network.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import {
  AROUND_BLUE,
  asDrawn,
  asTight,
  copy,
  cylinder,
  gap,
  HITCH,
  HOOK,
  ON_TOP,
  OVERHAND,
  replayed,
  ropeUsed,
  tighten,
  tyingWith,
  WRAP,
  type wrap,
} from './handTying.ts';
import { expectSame, held, pinStretch, pinsOf } from './pinHands.ts';
import type { Tying } from './tying.ts';

type Places = Parameters<typeof wrap>[1];

/** The same rope, however many points it has. Both ends of the stretch are exactly there. */
function expectSameLine(now: readonly SurfacePosition[], before: readonly SurfacePosition[]) {
  const ends = (path: readonly SurfacePosition[]) =>
    [path[0], path.at(-1)] as [SurfacePosition, SurfacePosition];
  expectSame(ends(now), ends(before));
  const line = (path: readonly SurfacePosition[]) =>
    path.flatMap((place) => {
      const { x, y, z } = cylinder.toPoint(place);
      return [x, y, z];
    });
  // Points of thick rope are further apart, so straight pieces between them cut corners a little.
  expect(gap(line(now), line(before))).toBeLessThan(0.2);
  expect(gap(line(before), line(now))).toBeLessThan(0.2);
}

function expectReplay(tying: Tying) {
  expect(replayed(tying)).toEqual(copy(tying));
}

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  const make = (places: Places) => tyingWith(thickness, places);

  it.each([
    { name: 'a wrap', places: WRAP, from: 0.4, to: 0.5 },
    { name: 'a loop on top', places: ON_TOP, from: 0.35, to: 0.6 },
    { name: 'a hook', places: HOOK, from: 0.35, to: 0.6 },
    { name: 'a hitch', places: HITCH, from: 0.3, to: 0.5 },
    { name: 'an overhand knot', places: OVERHAND, from: 0.35, to: 0.6 },
    { name: 'a loop around the blue ropes', places: AROUND_BLUE, from: 0.3, to: 0.5 },
  ])('keeps a pinned stretch of $name exactly, and how it is tied', ({ places, from, to }) => {
    const tying = make(places);
    const drawn = asDrawn(tying);
    pinStretch(tying, from, to);
    expect(pinsOf(tying)).toHaveLength(1);
    const before = held(tying, pinsOf(tying)[0] as Pin);
    expect(before.length).toBeGreaterThan(4);
    const used = ropeUsed(tying);
    // Twice, as every press starts from the rope as it lies.
    for (let n = 0; n < 2; n++) {
      tighten(tying);
      expect(pinsOf(tying)).toHaveLength(1);
      expectSameLine(held(tying, pinsOf(tying)[0] as Pin), before);
      expect(asTight(tying)).toEqual(drawn);
    }
    expect(ropeUsed(tying)).toBeLessThan(used);
    expectReplay(tying);
  });
});
