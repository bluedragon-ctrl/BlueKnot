import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../model/geometry.ts';
import { buildNetwork } from '../model/network.ts';
import { createStartingTie } from '../model/startingTie.ts';
import { type Pull, ROPE_THICKNESS, type Strands } from '../model/tie.ts';
import { createCylinder } from '../shapes/cylinder.ts';
import { bendRadius } from './bend.ts';
import { layRopes, pathLength, type RopeLine } from './layRopes.ts';
import { settle } from './settle.ts';

const RADIUS = 15;
const cylinder = createCylinder(RADIUS, 80);

/** Pulls the middle of a section sideways; negative is to the left. */
function pull(rope: string, sideways: number, between: [string, string] = ['k1', 'k2']): Pull {
  const u = sideways / (2 * Math.PI * RADIUS);
  const v = between[0] === 'k1' ? 0.625 : 0.375;
  return { rope, between, at: 0.5, to: { part: 'body', u: u < 0 ? u + 1 : u, v } };
}

/** Pulls sideways from where the section is held, so without going up or down. */
function pullAt(at: number, rope: string, sideways: number): Pull {
  const { to, ...rest } = pull(rope, sideways);
  return { ...rest, at, to: { ...to, v: 0.75 - 0.25 * at } };
}

function points(line: RopeLine): Vec3[] {
  return Array.from({ length: line.points.length / 3 }, (_, i) => ({
    x: line.points[i * 3] as number,
    y: line.points[i * 3 + 1] as number,
    z: line.points[i * 3 + 2] as number,
  }));
}

function setup(thickness: number, fixed: Strands = 2) {
  const network = buildNetwork(createStartingTie(thickness, { fixed, loose: 2 }));
  const start = layRopes(network, cylinder);
  const run = (pulls: Pull[], from = start, maxRounds?: number) =>
    settle(network, cylinder, from, pulls, maxRounds === undefined ? {} : { maxRounds });
  return { start, run };
}

const section = (line: RopeLine) => {
  const found = line.sections.find((s) => s.from === 'k1');
  if (!found) throw new Error('Section is missing');
  return found;
};

/** The upper section, with extra points in between to measure from. */
function sectionPoints(line: RopeLine): Vec3[] {
  const { first, last } = section(line);
  const own = points(line).slice(first, last + 1);
  return own.flatMap((p, i) => {
    const q = own[i + 1];
    if (!q) return [p];
    return [0, 0.25, 0.5, 0.75].map((t) => ({
      x: p.x + (q.x - p.x) * t,
      y: p.y + (q.y - p.y) * t,
      z: p.z + (q.z - p.z) * t,
    }));
  });
}

const closest = (a: Vec3[], b: Vec3[]) =>
  Math.min(...a.flatMap((p) => b.map((q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z))));

/** Sideways distance of the middle of a section from the centre line, along the surface. */
function opening(line: RopeLine, fromAxis: number): number {
  const { first, last } = section(line);
  const middle = points(line)[(first + last) / 2] as Vec3;
  return Math.atan2(middle.x, middle.z) * fromAxis;
}

const maxDifference = (a: RopeLine, b: RopeLine) =>
  Math.max(...a.points.map((value, i) => Math.abs(value - (b.points[i] as number))));

const cases = ([2, 1] as const).flatMap((strands) =>
  Object.entries(ROPE_THICKNESS).map(([size, thickness]) => ({ strands, size, thickness })),
);

describe.each(cases)('with $strands strands at $size thickness', ({ strands, thickness }) => {
  const { start, run } = setup(thickness, strands);
  const [startL, startR] = start as [RopeLine, RopeLine];
  const fromAxis = RADIUS + thickness / 2;

  const checkRules = (lines: readonly RopeLine[]) => {
    for (const line of lines) {
      for (const point of points(line)) {
        expect(cylinder.distance(point)).toBeGreaterThan(thickness / 2 - 1e-6);
      }
      for (const s of line.sections) {
        expect(pathLength(line.points, s.first, s.last)).toBeLessThan(s.length * 1.001);
      }
    }
  };

  it('leaves unpulled ropes exactly as they are', () => {
    const result = run([]);
    expect(result.settled).toBe(true);
    expect(result.lines).toEqual(start);
  });

  it('opens a section up to where it is pulled', () => {
    const result = run([pull('L', -4)]);
    const [left, right] = result.lines as [RopeLine, RopeLine];
    expect(result.settled).toBe(true);
    expect(result.taut).toEqual([]);
    expect(opening(left, RADIUS)).toBeCloseTo(-4, 3);
    checkRules(result.lines);

    // Everything outside the pulled section stays exactly in place.
    const { first, last } = section(left);
    expect(right.points).toEqual(startR.points);
    expect(left.points.slice(0, (first + 1) * 3)).toEqual(startL.points.slice(0, (first + 1) * 3));
    expect(left.points.slice(last * 3)).toEqual(startL.points.slice(last * 3));
  });

  it('follows the shortest path to the held point', () => {
    const [left] = run([pull('L', -4)]).lines as [RopeLine];
    const { first, last } = section(left);
    // Unrolled, a cylinder is flat, so the shortest path is a straight line.
    const flat = points(left).map((p) => ({ x: Math.atan2(p.x, p.z) * fromAxis, y: p.y }));
    const middle = (first + last) / 2;
    const a = flat[first] as { x: number; y: number };
    const b = flat[middle] as { x: number; y: number };
    for (let i = first; i <= middle; i++) {
      const p = flat[i] as { x: number; y: number };
      const t = (p.y - a.y) / (b.y - a.y);
      expect(p.x).toBeCloseTo(a.x + (b.x - a.x) * t, 2);
    }
  });

  it('stops when the slack runs out', () => {
    const result = run([pull('L', -12)]);
    const [left] = result.lines as [RopeLine];
    expect(result.settled).toBe(true);
    expect(result.taut).toEqual([0]);
    checkRules(result.lines);

    // Half the section is a straight line on the unrolled surface: Pythagoras gives its reach.
    const { first, length } = section(left);
    const knot = points(startL)[first] as Vec3;
    const reach = Math.sqrt((length / 2) ** 2 - 10 ** 2);
    const rope = { id: 'L', strands, thickness, length };
    const expected = Math.atan2(knot.x, knot.z) * fromAxis - reach;
    // The bend is round, which takes a little more rope than the sharp corner in this triangle.
    expect(opening(left, fromAxis)).toBeGreaterThan(expected - 0.01);
    expect(opening(left, fromAxis)).toBeLessThan(expected + 0.05 * bendRadius(rope));
  });

  it('opens wider the further it is pulled', () => {
    const widths = [-2, -3, -4, -5, -6].map((x) => {
      const [left] = run([pull('L', x)]).lines as [RopeLine];
      return -opening(left, RADIUS);
    });
    for (let i = 1; i < widths.length; i++) {
      expect(widths[i]).toBeGreaterThan((widths[i - 1] as number) + 0.1);
    }
  });

  it('makes a symmetric diamond when both sides are pulled', () => {
    const result = run([pull('L', -5), pull('R', 5)]);
    const [left, right] = result.lines.map(points) as [Vec3[], Vec3[]];
    expect(result.settled).toBe(true);
    checkRules(result.lines);
    left.forEach((p, i) => {
      const q = right[i] as Vec3;
      expect(q.x).toBeCloseTo(-p.x, 4);
      expect(q.y).toBeCloseTo(p.y, 4);
      expect(q.z).toBeCloseTo(p.z, 4);
    });
  });

  it('does not let a rope pass its neighbour', () => {
    const result = run([pull('L', 5)]);
    const [left, right] = result.lines.map(points) as [Vec3[], Vec3[]];
    expect(result.settled).toBe(true);
    left.forEach((p, i) => {
      expect((right[i] as Vec3).x - p.x).toBeGreaterThan(strands * thickness * 0.95);
    });
  });

  it.each([0.2, 0.35, 0.5, 0.8])(
    'keeps ropes pulled the same way side by side, held at %s',
    (at) => {
      // Steep ropes used to overlap, although they were far enough apart sideways.
      for (const [l, r] of [
        [-7, -5],
        [-5, -7],
        [5, 7],
        [7, 5],
        [-3, -7],
      ] as const) {
        const result = run([pullAt(at, 'L', l), pullAt(at, 'R', r)]);
        expect(result.settled).toBe(true);
        checkRules(result.lines);
        const [left, right] = result.lines.slice(0, 2).map(sectionPoints) as [Vec3[], Vec3[]];
        // Points are up to 1 cm apart, so rope cuts a corner around its neighbour a little. How much
        // depends on the points more than on the rope, so narrow rope may miss the same 0.48 mm.
        const width = strands * thickness;
        expect(closest(left, right)).toBeGreaterThan(Math.min(width * 0.94, width - 0.048));
      }
    },
  );

  it('gives identical numbers every time', () => {
    const pulls = [pull('L', -12), pull('R', 3, ['k2', 'k3'])];
    expect(run(pulls)).toEqual(run(pulls));
  });

  it('ends in the same place after a slow drag as after a direct pull', () => {
    for (const target of [-4, -12]) {
      let dragged = start;
      for (let x = -1; x >= target; x -= 0.5) dragged = run([pull('L', x)], dragged).lines;
      const direct = run([pull('L', target)]).lines;
      expect(maxDifference(dragged[0] as RopeLine, direct[0] as RopeLine)).toBeLessThan(0.01);
    }
  });

  it('says so when it did not finish', () => {
    const result = run([pull('L', -5)], start, 3);
    expect(result.settled).toBe(false);
    expect(result.rounds).toBe(3);
  });
});

it('refuses to pull a section that does not exist', () => {
  const { run } = setup(0.6);
  expect(() => run([{ ...pull('L', -4), between: ['k1', 'k3'] }])).toThrow('no section');
});
