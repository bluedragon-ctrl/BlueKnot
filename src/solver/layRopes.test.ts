import { expect, it } from 'vitest';
import type { Vec3 } from '../model/geometry.ts';
import { buildNetwork } from '../model/network.ts';
import { createStartingTie, STRAND_CHOICES, startingTie } from '../model/startingTie.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { createCylinder } from '../shapes/cylinder.ts';
import { layRopes } from './layRopes.ts';

const cylinder = createCylinder(startingTie.shape.radius, startingTie.shape.height);
const lay = (tie = startingTie) => layRopes(buildNetwork(tie), cylinder);

function toPoints(values: Float64Array | undefined): Vec3[] {
  if (!values) throw new Error('Rope is missing');
  return Array.from({ length: values.length / 3 }, (_, i) => ({
    x: values[i * 3] as number,
    y: values[i * 3 + 1] as number,
    z: values[i * 3 + 2] as number,
  }));
}

const [left, right] = lay().map((line) => toPoints(line.points)) as [Vec3[], Vec3[]];

it('rests every point on the surface', () => {
  for (const point of [...left, ...right]) {
    expect(cylinder.distance(point)).toBeCloseTo(0.3, 10);
  }
});

it('runs from the top to the bottom without gaps or doubled points', () => {
  for (const line of [left, right]) {
    expect(line[0]?.y).toBeCloseTo(36, 10);
    expect(line.at(-1)?.y).toBeCloseTo(-36, 10);
    line.slice(1).forEach((point, i) => {
      const previous = line[i] as Vec3;
      const gap = Math.hypot(point.x - previous.x, point.y - previous.y, point.z - previous.z);
      expect(gap).toBeGreaterThan(0.8);
      expect(gap).toBeLessThan(1.2);
    });
  }
});

it('takes the short way across the front, where u jumps from 1 to 0', () => {
  for (const point of [...left, ...right]) expect(point.z).toBeGreaterThan(15);
});

it('keeps the ropes side by side, touching but not overlapping', () => {
  left.forEach((point, i) => {
    const gap = (right[i] as Vec3).x - point.x;
    expect(gap).toBeGreaterThan(1.19);
    expect(gap).toBeLessThan(1.3);
  });
});

it('gives identical numbers every time', () => {
  expect(lay()).toEqual(lay());
});

const thicknesses = Object.entries(ROPE_THICKNESS);
const cases = Object.entries(STRAND_CHOICES).flatMap(([name, strands]) =>
  thicknesses.map(([size, thickness]) => ({ name, size, strands, thickness })),
);

it.each(cases)(
  'fits $name ropes of $size thickness on the surface, touching',
  ({ strands, thickness }) => {
    const [l, r] = lay(createStartingTie(thickness, strands)).map((line) =>
      toPoints(line.points),
    ) as [Vec3[], Vec3[]];
    for (const point of [...l, ...r]) {
      expect(cylinder.distance(point)).toBeCloseTo(thickness / 2, 10);
    }
    l.forEach((point, i) => {
      const gap = (r[i] as Vec3).x - point.x;
      expect(gap).toBeGreaterThan(strands.fixed * thickness * 0.99);
      expect(gap).toBeLessThan(strands.fixed * thickness * 1.1);
    });
  },
);

it.each(cases)(
  'passes through each knot at the same height on both $name ropes, at $size thickness',
  ({ strands, thickness }) => {
    for (const line of lay(createStartingTie(thickness, strands)).slice(0, 2)) {
      const heights = line.sections.slice(1).map((s) => line.points[s.first * 3 + 1]);
      expect(heights).toEqual([20, 0, -20].map((y) => expect.closeTo(y, 9)));
    }
  },
);
