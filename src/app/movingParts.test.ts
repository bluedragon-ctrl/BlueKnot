import { describe, expect, it } from 'vitest';
import type { SurfacePosition } from '../model/geometry.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { distanceBetween } from '../solver/route.ts';
import {
  AROUND_BLUE,
  asDrawn,
  asTight,
  at,
  copy,
  crossings,
  cylinder,
  flat,
  folds,
  HOOK,
  loose,
  ON_TOP,
  OVERHAND,
  replayed,
  ropeUsed,
  START,
  strands,
  TOUCHING,
  tighten,
  tyingWith,
  WRAP,
  type wrap,
} from './handTying.ts';
import type { Drag, DragState, Tying } from './tying.ts';

type How = 'over' | 'under' | 'stop';
type Places = Parameters<typeof wrap>[1];

/** Takes the rope at a share of its path, and moves it by turns and height in small moves. */
function take(tying: Tying, share: number) {
  const { path } = loose(tying).route;
  const place = Math.round(path.length * share);
  const from = path[place - 1] ?? at(START[0], START[1]);
  const drag: Drag = tying.startDrag({ kind: 'part', rope: 'P', place }, 0, false);
  const moveBy = (du: number, dv: number, moves = 6, how: How = 'stop') => {
    let state: DragState | undefined;
    for (let i = 1; i <= moves; i++) {
      state = drag.moveTo(
        at(from.u + (du * i) / moves, from.v + (dv * i) / moves),
        how === 'under',
        how === 'stop',
      );
    }
    return state as DragState;
  };
  return { drag, moveBy, from };
}

/** Where the held place is now. */
const heldAt = (tying: Tying, { part }: DragState) =>
  loose(tying).route.path[Math.round(part?.place ?? 0) - 1] ?? at(0, 0);

function expectPassing(path: readonly SurfacePosition[], places: readonly SurfacePosition[]) {
  for (const p of places) {
    expect(Math.min(...path.map((q) => distanceBetween(cylinder, p, q)))).toBeLessThan(1e-6);
  }
}

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  const make = (places: Places) => tyingWith(thickness, places);

  it.each([
    { name: 'a turn', places: WRAP, share: 0.45, du: 0, dv: -0.08 },
    { name: 'a hook', places: HOOK, share: 0.45, du: -0.1, dv: 0 },
    { name: 'an overhand knot', places: OVERHAND, share: 0.6, du: -0.12, dv: 0.12 },
    // Not as far as where its end goes under the blue ropes. Held rope lies on top of all that there.
    { name: 'a loop around the blue ropes', places: AROUND_BLUE, share: 0.4, du: 0, dv: 0.08 },
  ])('keeps the crossings of $name, on release and replay too', ({ places, share, du, dv }) => {
    for (const tight of [false, true]) {
      const tying = make(places);
      if (tight) tighten(tying, 20);
      const before = crossings(tying);
      const blue = [flat(tying, 'L').points, flat(tying, 'R').points];
      const { drag, moveBy } = take(tying, share);
      moveBy(du, dv);
      expect(crossings(tying)).toEqual(before);
      expect([flat(tying, 'L').points, flat(tying, 'R').points]).toEqual(blue);
      // Moving tight thick rope can leave a pinched bend, a known weak point. In slightly different
      // places that happened in about 1 of 16 cases, before and after 0.12.3.
      const pinched = tight && thickness >= ROPE_THICKNESS.mid ? 1 : 0;
      expect(folds(flat(tying, 'P'), thickness)).toBeLessThanOrEqual(pinched);
      const shown = copy(tying);
      drag.finish();
      expect(copy(tying)).toEqual(shown);
      expect(replayed(tying)).toEqual(shown);
    }
  });

  it('opens a loop, with rope from the end, and leaves the rest of the rope', () => {
    const tying = make(OVERHAND);
    const [used, old] = [ropeUsed(tying), loose(tying).route.path];
    const { moveBy, from } = take(tying, 0.6);
    // Not quite to its first part, where it would stop. Thick doubled rope needs some room there.
    const state = moveBy(-0.08, 0.08);
    expect(state).toMatchObject({ taut: false, part: { stopped: false } });
    expect(
      distanceBetween(cylinder, heldAt(tying, state), at(from.u - 0.08, from.v + 0.08)),
    ).toBeLessThan(0.1);
    expect(ropeUsed(tying)).toBeGreaterThan(used + 5);
    const now = loose(tying).route.path;
    expect(now.at(-1)).toEqual(old.at(-1));
    // Everything further than the moving stretch is where it was.
    const far = old.filter((p) => distanceBetween(cylinder, p, from) > 14);
    expect(far.length).toBeGreaterThan(3);
    expectPassing(now, far);
  });

  it('goes back to how it was when moved back', () => {
    const tying = make(OVERHAND);
    const old = loose(tying).route.path;
    const { drag, moveBy, from } = take(tying, 0.6);
    moveBy(-0.12, 0.12);
    drag.moveTo(from);
    // Only with more places in between, which makes its measured length differ a little.
    expectPassing(loose(tying).route.path, old);
  });

  it('stops at a rope it does not cross', () => {
    const tying = make([START, [0.1, 0.4]]);
    // Between two knots, as these are wider than the ropes.
    const { moveBy, from } = take(tying, 0.55);
    expect(Math.abs(from.v - 0.625)).toBeLessThan(0.06);
    const state = moveBy(-0.2, 0, 12);
    expect(state.part?.stopped).toBe(true);
    expect(crossings(tying)).toEqual([]);
    // Side by side with the right blue rope, which stayed.
    const { u } = heldAt(tying, state);
    const beside = (strands.fixed * thickness) / 2 / (2 * Math.PI * 15);
    const apart = (u - Math.round(u) - beside) * 2 * Math.PI * 15;
    expect(apart).toBeGreaterThan(TOUCHING * thickness * 0.85);
    expect(apart).toBeLessThan(TOUCHING * thickness * 1.3 + 0.3);
  });

  it('can move a loop that lies on top off the blue ropes', () => {
    const tying = make(ON_TOP);
    tighten(tying, 20);
    take(tying, 0.45).moveBy(0.35, 0);
    const left = crossings(tying);
    expect(left.length % 2).toBe(0);
    expect(left.every((c) => c.endsWith('over'))).toBe(true);
  });

  it('can be wrapped and tightened further afterwards', () => {
    const tying = make(OVERHAND);
    const before = crossings(tying);
    const { drag, moveBy } = take(tying, 0.6);
    moveBy(-0.12, 0.12);
    drag.finish();
    const moved = loose(tying).route.path;
    const end = moved.at(-1) ?? at(0, 0);
    const wrapping = tying.startDrag({ kind: 'end', rope: 'P' }, 1, false);
    for (let i = 1; i <= 10; i++) wrapping.moveTo(at(end.u + i * 0.005, end.v - i * 0.005));
    wrapping.finish();
    expect(loose(tying).route.path.slice(0, 40)).toEqual(moved.slice(0, 40));
    expect(crossings(tying)).toEqual(before);
    const drawn = asDrawn(tying);
    expect(tighten(tying).amount).toBeGreaterThan(5);
    expect(asTight(tying)).toEqual(drawn);
  });
});

it('goes taut when the rope is used up', () => {
  // Fourteen centimetres apart, so that turns do not get in the way.
  const turns: Places = [START, [-2, 0.72], [-4, 0.5], [-6, 0.28]];
  const tying = tyingWith(0.6, turns);
  let state = take(tying, 0.5).moveBy(0, 0.05);
  for (let i = 0; i < 12 && !state.taut; i++) {
    const { drag, moveBy } = take(tying, 0.1 + i * 0.07);
    state = moveBy(0, i % 2 ? 0.05 : -0.05);
    drag.finish();
  }
  expect(state.taut).toBe(true);
  expect(state.part?.left).toBeGreaterThanOrEqual(0);
  expect(ropeUsed(tying)).toBeLessThanOrEqual(600);
});

it('does not jump to the other way round behind the object', () => {
  const tying = tyingWith(0.6, [START, [0.1, 0.4]]);
  const { drag, from } = take(tying, 0.5);
  for (let i = 1; i <= 44; i++) drag.moveTo(at(from.u + i * 0.01, from.v));
  const used = ropeUsed(tying);
  for (let i = 45; i <= 60; i++) drag.moveTo(at(from.u + i * 0.01, from.v));
  expect(ropeUsed(tying)).toBeGreaterThan(used - 1);
});
