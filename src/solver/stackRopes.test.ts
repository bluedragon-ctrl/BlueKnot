import { describe, expect, it } from 'vitest';
import type { SurfacePosition, Vec3 } from '../model/geometry.ts';
import { buildNetwork } from '../model/network.ts';
import { createStartingTie, STRAND_CHOICES, type StrandChoice } from '../model/startingTie.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { createCylinder } from '../shapes/cylinder.ts';
import { inspectRopes } from './inspect.ts';
import { layRopes, type RopeLine } from './layRopes.ts';
import { stackRopes } from './stackRopes.ts';

const cylinder = createCylinder(15, 80);

/** Turns around the object from the rope's start, `drop` of the height lower each time. */
function wrapPath(turns: number, drop: number, from = 0.84): SurfacePosition[] {
  return Array.from({ length: turns * 40 }, (_, i) => {
    const turn = (i + 1) / 40;
    return { part: 'body', u: (0.1 + turn) % 1, v: from - drop * turn };
  });
}

function lay(thickness: number, strands: StrandChoice, path: SurfacePosition[]) {
  const tie = createStartingTie(thickness, strands);
  const network = buildNetwork({
    ...tie,
    steps: [...tie.steps, { id: 'w', do: 'wrap', rope: 'P', path }],
  });
  const flat = layRopes(network, cylinder);
  return { network, flat, lines: stackRopes(network, cylinder, flat) };
}

const toPoints = ({ points }: RopeLine): Vec3[] =>
  Array.from({ length: points.length / 3 }, (_, i) => ({
    x: points[i * 3] as number,
    y: points[i * 3 + 1] as number,
    z: points[i * 3 + 2] as number,
  }));

/** Closest distance between points of two lines. Points are at most 1 cm apart. */
function closest(a: Vec3[], b: Vec3[]): number {
  let least = Number.POSITIVE_INFINITY;
  for (const p of a) {
    for (const q of b) least = Math.min(least, Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z));
  }
  return least;
}

const cases = Object.entries(STRAND_CHOICES).flatMap(([name, strands]) =>
  Object.entries(ROPE_THICKNESS).map(([size, thickness]) => ({ name, size, strands, thickness })),
);

describe.each(cases)('$name ropes at $size thickness', ({ strands, thickness }) => {
  const { network, flat, lines } = lay(thickness, strands, wrapPath(4, 0.18));
  const wrapped = toPoints(lines[2] as RopeLine);

  it('passes over the ropes and knots underneath', () => {
    for (const under of lines.slice(0, 2)) {
      expect(closest(wrapped, toPoints(under))).toBeGreaterThan(thickness * 0.98);
    }
    // Crossing a rope lifts by one strand, crossing a knot by two.
    const highest = Math.max(...wrapped.map((p) => cylinder.distance(p)));
    expect(highest).toBeGreaterThan(thickness * 1.4);
    // The knot is flat, so its edges stand further from the curved surface than its middle.
    const edge = (strands.fixed * thickness) ** 2 / (2 * 15);
    expect(highest).toBeLessThan(thickness * 2.5 + edge + 0.01);
  });

  it('does not sink into the ropes it crosses', () => {
    // Points of thin rope can lie on both sides of the rope below, and none on top of it.
    const { overlaps, wrongOrder } = inspectRopes(network, lines, cylinder);
    expect(wrongOrder).toEqual([]);
    const ropes = overlaps.filter(({ between }) => !between.some((name) => name.startsWith('k')));
    expect(Math.max(0, ...ropes.map(({ depth }) => depth))).toBeLessThan(0.1);
  });

  it('rests on the surface away from them', () => {
    const behind = wrapped.filter((p) => p.z < -5);
    for (const p of behind) expect(cylinder.distance(p)).toBeCloseTo(thickness / 2, 6);
  });

  it('leaves the other ropes alone', () => {
    expect(lines[0]).toBe(flat[0]);
    expect(lines[1]).toBe(flat[1]);
  });

  it('has no sudden steps', () => {
    wrapped.slice(1).forEach((p, i) => {
      const step = cylinder.distance(p) - cylinder.distance(wrapped[i] as Vec3);
      expect(Math.abs(step)).toBeLessThan(thickness);
    });
  });

  it('stacks turns laid exactly over each other, one strand higher each time', () => {
    // At this height the ropes underneath are straight, with no knots.
    const line = toPoints(lay(thickness, strands, wrapPath(3, 0)).lines[2] as RopeLine);
    const behind = line.filter((p) => p.z < -14).map((p) => cylinder.distance(p));
    expect(Math.max(...behind)).toBeCloseTo(thickness * 2.5, 1);
    expect(Math.min(...behind)).toBeCloseTo(thickness * 0.5, 6);
  });

  it('gives identical numbers every time', () => {
    expect(lay(thickness, strands, wrapPath(4, 0.18)).lines).toEqual(lines);
  });
});
