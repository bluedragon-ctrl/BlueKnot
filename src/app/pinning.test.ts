import { describe, expect, it } from 'vitest';
import type { SurfacePosition } from '../model/geometry.ts';
import type { Pin } from '../model/network.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { distanceBetween } from '../solver/route.ts';
import {
  AROUND_BLUE,
  at,
  copy,
  crossings,
  cylinder,
  flat,
  folds,
  HITCH,
  HOOK,
  loose,
  ON_TOP,
  OVERHAND,
  ropeUsed,
  spare,
  tighten,
  tyingWith,
  WRAP,
  type wrap,
} from './handTying.ts';
import type { Tying } from './tying.ts';

type Places = Parameters<typeof wrap>[1];

const pathOf = (tying: Tying) => loose(tying).route.path;
const pinsOf = (tying: Tying) => loose(tying).pins ?? [];
const placeAt = (tying: Tying, share: number) => Math.round(pathOf(tying).length * share);
/** The places a pin holds. */
const held = (tying: Tying, { from, to }: Pin) => pathOf(tying).slice(from - 1, to);

/** Pins the rope between two shares of its path, with the mouse following the rope. */
function pinStretch(tying: Tying, from: number, to: number) {
  const [first, last] = [placeAt(tying, from), placeAt(tying, to)];
  const path = pathOf(tying);
  const drag = tying.startDrag({ kind: 'pin', rope: 'P', place: first }, 0, false);
  for (let i = first; i <= last; i++) drag.moveTo(path[i - 1] as SurfacePosition);
  drag.finish();
}

function expectSame(now: readonly SurfacePosition[], before: readonly SurfacePosition[]) {
  expect(now).toHaveLength(before.length);
  now.forEach((p, i) => {
    expect(distanceBetween(cylinder, p, before[i] as SurfacePosition)).toBeLessThan(1e-9);
  });
}

function expectReplay(tying: Tying, thickness: number) {
  const shown = copy(tying);
  tying.setThickness(thickness === 1 ? 0.6 : 1);
  tying.setThickness(thickness);
  expect(copy(tying)).toEqual(shown);
}

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  const make = (places: Places) => tyingWith(thickness, places);

  it.each([
    { name: 'a wrap', places: WRAP, from: 0.4, to: 0.5 },
    { name: 'a loop on top', places: ON_TOP, from: 0.35, to: 0.6 },
    { name: 'a hook', places: HOOK, from: 0.35, to: 0.6 },
    { name: 'a hitch', places: HITCH, from: 0.3, to: 0.5 },
    { name: 'an overhand knot', places: OVERHAND, from: 0.35, to: 0.6 },
    { name: 'a knot around the blue ropes', places: AROUND_BLUE, from: 0.3, to: 0.5 },
  ])('keeps a pinned stretch of $name exactly, and its crossings', ({ places, from, to }) => {
    const tying = make(places);
    const rows = crossings(tying);
    pinStretch(tying, from, to);
    expect(pinsOf(tying)).toHaveLength(1);
    const before = held(tying, pinsOf(tying)[0] as Pin);
    expect(before.length).toBeGreaterThan(4);
    const used = ropeUsed(tying);
    // Twice, as every press starts from the rope as it lies.
    for (let n = 0; n < 2; n++) {
      tighten(tying);
      expect(pinsOf(tying)).toHaveLength(1);
      expectSame(held(tying, pinsOf(tying)[0] as Pin), before);
      expect(crossings(tying).sort()).toEqual([...rows].sort());
    }
    expect(ropeUsed(tying)).toBeLessThan(used);
    expectReplay(tying, thickness);
  });

  it('holds a single place, until the pin is removed', () => {
    const tying = make(ON_TOP);
    const free = make(ON_TOP);
    tighten(free);
    // Beyond both blue ropes, where the loop turns back.
    const away = pathOf(tying).map((p) => distanceBetween(cylinder, p, at(-0.12, 0.61)));
    tying.togglePin('P', away.indexOf(Math.min(...away)) + 1);
    const [pin] = pinsOf(tying) as [Pin];
    expect(pin.from).toBe(pin.to);
    const before = held(tying, pin);
    tighten(tying);
    expectSame(held(tying, pinsOf(tying)[0] as Pin), before);
    // The loop would slide off otherwise.
    expect(crossings(tying)).toHaveLength(4);
    expect(folds(flat(tying, 'P'), thickness)).toBe(0);

    tying.togglePin('P', (pinsOf(tying)[0] as Pin).from);
    expect(pinsOf(tying)).toEqual([]);
    tighten(tying);
    expect(crossings(tying)).toEqual([]);
    expect(ropeUsed(tying)).toBeLessThan(ropeUsed(free) * 1.01);
    expectReplay(tying, thickness);
  });

  it('moves along with rope moved by hand, and holds it there', () => {
    const tying = make(WRAP);
    tying.togglePin('P', placeAt(tying, 0.45));
    const { from: place } = pinsOf(tying)[0] as Pin;
    const start = pathOf(tying)[place - 1] as SurfacePosition;
    const target = at(start.u, start.v - 0.03);
    const drag = tying.startDrag({ kind: 'part', rope: 'P', place }, 0, false);
    for (let i = 1; i <= 6; i++) drag.moveTo(at(start.u, start.v - i * 0.005), false, true);
    drag.finish();
    const [pinned] = held(tying, pinsOf(tying)[0] as Pin) as [SurfacePosition];
    expect(distanceBetween(cylinder, pinned, target)).toBeLessThan(0.1);
    tighten(tying);
    expectSame(held(tying, pinsOf(tying)[0] as Pin), [pinned]);
    expectReplay(tying, thickness);
  });

  it('stays when the end is dragged on, and goes when the rope there is picked up', () => {
    const tying = make(WRAP);
    pinStretch(tying, 0.4, 0.5);
    const before = held(tying, pinsOf(tying)[0] as Pin);
    const end = pathOf(tying).at(-1) as SurfacePosition;
    const drag = (du: number, dv: number) => {
      const held = tying.startDrag({ kind: 'end', rope: 'P' }, 1, false);
      const from = pathOf(tying).at(-1) as SurfacePosition;
      const count = Math.ceil(Math.abs(du) * 200 + Math.abs(dv) * 200);
      for (let i = 1; i <= count; i++) {
        held.moveTo(at(from.u + (du * i) / count, from.v + (dv * i) / count));
      }
      held.finish();
    };
    drag(-0.1, -0.05);
    expectSame(held(tying, pinsOf(tying)[0] as Pin), before);
    expect(distanceBetween(cylinder, pathOf(tying).at(-1) as SurfacePosition, end)).toBeGreaterThan(
      5,
    );
    expectReplay(tying, thickness);
    // Back the way it came, to the start.
    drag(0.1, 0.05);
    for (const [du, dv] of [
      [0.5, 0.26],
      [1, 0.04],
      [0.95, 0.13],
    ] as const) {
      drag(du, dv);
    }
    expect(pinsOf(tying)).toEqual([]);
    expectReplay(tying, thickness);
  });

  it('keeps a pull at the end from what lies before the pin', () => {
    const drag = (pinned: boolean) => {
      const tying = make(HOOK);
      tighten(tying, 10);
      const before = spare(tying, 'L');
      if (pinned) tying.togglePin('P', placeAt(tying, 0.85));
      const held = tying.startDrag({ kind: 'end', rope: 'P' }, 1, false);
      for (let i = 1; i <= 20; i++) held.moveTo(at(0.2 + i * 0.01, 0.5 - i * 0.002));
      held.finish();
      expectReplay(tying, thickness);
      return before - spare(tying, 'L');
    };
    expect(drag(true)).toBeCloseTo(0, 6);
  });
});

it('joins pins that touch, and removes one with a click on it', () => {
  const tying = tyingWith(0.6, WRAP);
  pinStretch(tying, 0.2, 0.3);
  pinStretch(tying, 0.6, 0.7);
  expect(pinsOf(tying)).toHaveLength(2);
  pinStretch(tying, 0.25, 0.4);
  expect(pinsOf(tying)).toHaveLength(2);
  const [first, second] = pinsOf(tying) as [Pin, Pin];
  tying.togglePin('P', (first.from + first.to) / 2);
  expect(pinsOf(tying)).toEqual([second]);
  // Not on the pin, and only looking for one to remove.
  tying.togglePin('P', 5, true);
  expect(pinsOf(tying)).toEqual([second]);
  tying.reset();
  expect(pinsOf(tying)).toEqual([]);
});

it('follows the rope past places where it crosses itself', () => {
  const tying = tyingWith(0.6, OVERHAND);
  const path = pathOf(tying);
  const crossing = loose(tying).crossings.find((c) => c.with !== undefined);
  const [first, last] = [Math.floor(crossing?.with ?? 0) - 3, Math.ceil(crossing?.with ?? 0) + 3];
  const drag = tying.startDrag({ kind: 'pin', rope: 'P', place: first }, 0, false);
  let place = 0;
  for (let i = first; i <= last; i++) {
    place = drag.moveTo(path[i - 1] as SurfacePosition).pin?.place ?? 0;
    expect(Math.abs(place - i)).toBeLessThan(1);
  }
  drag.cancel();
  expect(pinsOf(tying)).toEqual([]);
});
