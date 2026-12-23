import { describe, expect, it } from 'vitest';
import type { SurfacePosition, Vec3 } from '../model/geometry.ts';
import type { Crossing } from '../model/tie.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import type { RopeLine } from '../solver/layRopes.ts';
import { distanceBetween } from '../solver/route.ts';
import { cylinder, startTying, strands, TOUCHING } from './handTying.ts';
import type { Grip, Tying } from './tying.ts';

const end: Grip = { kind: 'end', rope: 'P' };
const at = (u: number, v: number): SurfacePosition => ({ part: 'body', u: u - Math.floor(u), v });

type Way = (turns: number) => boolean;
const over: Way = () => false;

/** Drags the red rope to the left, over the front, in moves like those of a pointer. */
function drag(tying: Tying, places: [number, number][], under: Way = over) {
  const held = tying.startDrag(end, 1, false);
  let from = places[0] as [number, number];
  let state = held.moveTo(at(...from), under(from[0]));
  for (const to of places.slice(1)) {
    const steps = Math.ceil(distanceBetween(cylinder, at(...from), at(...to)) / 0.8) * 2;
    for (let i = 1; i <= steps; i++) {
      const u = from[0] + ((to[0] - from[0]) * i) / steps;
      state = held.moveTo(at(u, from[1] + ((to[1] - from[1]) * i) / steps), under(u));
    }
    from = to;
  }
  return { held, state };
}

const crossings = (tying: Tying): readonly Crossing[] =>
  tying.scene.network.sections.find((s) => s.rope === 'P')?.crossings ?? [];
const unders = (tying: Tying) => crossings(tying).map((c) => `${c.rope} ${c.under}`);

const toPoints = ({ points }: RopeLine): Vec3[] =>
  Array.from({ length: points.length / 3 }, (_, i) => ({
    x: points[i * 3] as number,
    y: points[i * 3 + 1] as number,
    z: points[i * 3 + 2] as number,
  }));

/** How much higher the wrapped rope is than another, where their centre lines cross. */
function heightAbove(tying: Tying, rope: string): number {
  const [wrapped, other] = ['P', rope].map((id) =>
    toPoints(tying.scene.lines.find((l) => l.rope === id) as RopeLine),
  ) as [Vec3[], Vec3[]];
  let nearest = Number.POSITIVE_INFINITY;
  let height = Number.NaN;
  for (const p of wrapped) {
    for (const q of other) {
      const [a, b] = [p, q].map((x) => cylinder.toPoint(cylinder.toSurface(x))) as [Vec3, Vec3];
      const away = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      if (away >= nearest) continue;
      nearest = away;
      height = cylinder.distance(p) - cylinder.distance(q);
    }
  }
  return height;
}

/** Halfway between the upper two knots, where there is room to pass. */
const FREE_HEIGHT = 0.63;
const start: [number, number][] = [
  [0.1, 0.84],
  [0.1, FREE_HEIGHT],
];
const across: [number, number][] = [...start, [-0.15, FREE_HEIGHT]];

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  const make = () => startTying(thickness);

  it('passes over both ropes without Shift', () => {
    const tying = make();
    drag(tying, across);
    expect(unders(tying)).toEqual(['R false', 'L false']);
    expect(heightAbove(tying, 'L')).toBeGreaterThan(thickness * 0.95);
  });

  it('passes under both ropes, which rise instead', () => {
    const tying = make();
    drag(tying, across, () => true);
    expect(unders(tying)).toEqual(['R true', 'L true']);
    for (const rope of ['L', 'R']) {
      expect(heightAbove(tying, rope)).toBeLessThan(-thickness * 0.95);
    }
    const wrapped = toPoints(tying.scene.lines[2] as RopeLine);
    for (const p of wrapped) expect(cylinder.distance(p)).toBeCloseTo(thickness / 2, 6);
  });

  it('weaves under one rope and over the next', () => {
    const tying = make();
    drag(tying, across, (u) => u > 0);
    expect(unders(tying)).toEqual(['R true', 'L false']);
    expect(heightAbove(tying, 'R')).toBeLessThan(-thickness * 0.9);
    expect(heightAbove(tying, 'L')).toBeGreaterThan(thickness * 0.9);
  });

  it.each([-0.1, -0.13])('stays low where the rope hooks back at %s', (turn) => {
    const tying = make();
    const upper: [number, number][] = [
      [0.1, 0.84],
      [0.1, 0.65],
      [turn, 0.65],
      [turn, 0.58],
    ];
    const lower: [number, number][] = [...upper, [0.12, 0.58], [0.12, 0.5]];
    let turned = false;
    drag(tying, lower, (u) => {
      turned ||= u <= turn;
      return turned;
    });
    expect(unders(tying)).toEqual(['R false', 'L false', 'L true', 'R true']);
    // On each other at most: the hooked rope, a blue one, and the hooked rope again.
    for (const line of tying.scene.lines) {
      const highest = Math.max(...toPoints(line).map((p) => cylinder.distance(p)));
      expect(highest).toBeLessThan(thickness * 3.6);
    }
  });

  it('looks the same after letting go, and with Shift released later', () => {
    const tying = make();
    const { held } = drag(tying, across, (u) => u > -0.08);
    const shown = tying.scene.lines;
    held.finish();
    expect(tying.scene.lines).toEqual(shown);
    expect(unders(tying)).toEqual(['R true', 'L true']);
  });

  it('keeps passing under when the section above is pulled', () => {
    const tying = make();
    drag(tying, across, () => true).held.finish();
    const pull = tying.startDrag({ kind: 'section', rope: 'L', between: ['k1', 'k2'] }, 0.5, true);
    for (let i = 1; i <= 20; i++) pull.moveTo(at(-0.002 * i, 0.625));
    pull.finish();
    for (const rope of ['L', 'R']) {
      expect(heightAbove(tying, rope)).toBeLessThan(-thickness * 0.8);
    }
  });

  it('tucks the end under its own earlier turn', () => {
    const tying = make();
    const once: [number, number][] = [...start, [-1.1, FREE_HEIGHT - 0.1]];
    const back: [number, number][] = [...once, [-1.1, FREE_HEIGHT + 0.1]];
    // Down, once around to the left and a little further, then up past the first turn.
    const { state } = drag(tying, back, (u) => u < -1.09);
    const own = crossings(tying).filter((c) => c.rope === 'P');
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({ under: true });
    expect(state.settled).toBe(true);
  });

  it('goes over a knot, and says there is no room under it', () => {
    const tying = make();
    const knot: [number, number][] = [
      [0.1, 0.84],
      [0.1, 0.75],
      [0, 0.75],
    ];
    const { state } = drag(tying, knot, () => true);
    expect(state.wrap?.blocked).toBe(true);
    const wrapped = toPoints(tying.scene.lines[2] as RopeLine);
    const last = wrapped.at(-1) as Vec3;
    // The doubled rope settles a little into the grooves between the knot's turns.
    expect(cylinder.distance(last)).toBeGreaterThan(thickness * 2.3);
  });
});

it('forgets a crossing when the rope is dragged back', () => {
  const tying = startTying(0.6);
  drag(tying, [...across, [0.1, FREE_HEIGHT]], () => true);
  expect(crossings(tying)).toEqual([]);
  expect(tying.scene.lines[0]).toBe(tying.scene.flat[0]);
});

it('lets the choice change until the rope is crossed', () => {
  const tying = startTying(0.6);
  // Where the red rope starts to touch the right blue one, whose centre is half its width away.
  const edge = ((strands.fixed / 2 + TOUCHING) * 0.6) / (2 * Math.PI * 15);
  const held = drag(tying, [...start, [edge * 1.05, FREE_HEIGHT]]).held;
  held.moveTo(at(edge * 0.94, FREE_HEIGHT), false);
  expect(unders(tying)).toEqual(['R false']);
  held.moveTo(at(edge * 0.94, FREE_HEIGHT), true);
  expect(unders(tying)).toEqual(['R true']);
});

it('keeps over and under when the thickness changes', () => {
  const tying = startTying(ROPE_THICKNESS.min);
  drag(tying, across, (u) => u > 0).held.finish();
  tying.setThickness(ROPE_THICKNESS.max);
  expect(heightAbove(tying, 'R')).toBeLessThan(-ROPE_THICKNESS.max * 0.9);
  expect(heightAbove(tying, 'L')).toBeGreaterThan(ROPE_THICKNESS.max * 0.9);
});
