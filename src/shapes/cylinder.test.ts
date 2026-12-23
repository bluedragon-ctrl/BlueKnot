import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../model/geometry.ts';
import { createCylinder } from './cylinder.ts';

const cylinder = createCylinder(15, 80);

describe('distance', () => {
  it.each<[string, Vec3, number]>([
    ['on the side', { x: 15, y: 0, z: 0 }, 0],
    ['on the top', { x: 0, y: 40, z: 0 }, 0],
    ['beside it', { x: 0, y: 10, z: 20 }, 5],
    ['above it', { x: 3, y: 47, z: 0 }, 7],
    ['past the rim', { x: 18, y: 44, z: 0 }, 5],
    ['at the centre', { x: 0, y: 0, z: 0 }, -15],
    ['inside, near the top', { x: 0, y: 38, z: 0 }, -2],
  ])('%s', (_, point, expected) => {
    expect(cylinder.distance(point)).toBeCloseTo(expected, 12);
  });
});

describe('normal', () => {
  const points: Vec3[] = [
    { x: 20, y: 5, z: 7 },
    { x: -9, y: -3, z: 8 },
    { x: 4, y: 45, z: -2 },
    { x: 4, y: -39, z: -2 },
    { x: 17, y: 43, z: 5 },
    { x: -17, y: -43, z: 5 },
  ];

  it.each(points)('points where distance grows fastest, at $x, $y, $z', (p) => {
    const h = 1e-5;
    const slope = (dx: number, dy: number, dz: number) =>
      (cylinder.distance({ x: p.x + dx, y: p.y + dy, z: p.z + dz }) -
        cylinder.distance({ x: p.x - dx, y: p.y - dy, z: p.z - dz })) /
      (2 * h);
    const normal = cylinder.normal(p);
    expect(normal.x).toBeCloseTo(slope(h, 0, 0), 6);
    expect(normal.y).toBeCloseTo(slope(0, h, 0), 6);
    expect(normal.z).toBeCloseTo(slope(0, 0, h), 6);
  });

  it('stays usable on the axis', () => {
    expect(cylinder.normal({ x: 0, y: 0, z: 0 })).toEqual({ x: 0, y: 0, z: 1 });
  });
});

describe('surface positions', () => {
  it('start at the front and grow towards +X', () => {
    const front = cylinder.toPoint({ part: 'body', u: 0, v: 0.5 });
    const right = cylinder.toPoint({ part: 'body', u: 0.25, v: 1 });
    expect(front.z).toBeCloseTo(15, 12);
    expect(right.x).toBeCloseTo(15, 12);
    expect(right.y).toBeCloseTo(40, 12);
  });

  it('convert to 3D and back without change, all the way round', () => {
    for (let i = 0; i < 40; i++) {
      for (const v of [0, 0.3, 1]) {
        const start = { part: 'body', u: i / 40, v };
        const point = cylinder.toPoint(start);
        const back = cylinder.toSurface(point);
        expect(Math.abs(cylinder.distance(point))).toBeLessThan(1e-12);
        expect(back.u).toBeCloseTo(start.u, 12);
        expect(back.v).toBeCloseTo(start.v, 12);
      }
    }
  });

  it('keep the same place on a cylinder of another size', () => {
    const small = createCylinder(5, 20);
    const position = cylinder.toSurface({ x: 15, y: 20, z: 0 });
    const point = small.toPoint(position);
    expect(point.x).toBeCloseTo(5, 12);
    expect(point.y).toBeCloseTo(5, 12);
  });

  it('limit height to the side of the cylinder', () => {
    expect(cylinder.toSurface({ x: 15, y: 99, z: 0 }).v).toBe(1);
  });

  it('reject an unknown part', () => {
    expect(() => cylinder.toPoint({ part: 'arm', u: 0, v: 0 })).toThrow('arm');
  });
});

it('rejects impossible sizes', () => {
  expect(() => createCylinder(0, 10)).toThrow(RangeError);
  expect(() => createCylinder(10, Number.NaN)).toThrow(RangeError);
});

describe('looking at the surface', () => {
  const body = createCylinder(15, 80);
  const eye = { x: 0, y: 0, z: 155 };

  it('finds the near side', () => {
    const { u, v } = body.lookAt(eye, { x: 0, y: 0.1, z: -1 });
    expect(u).toBeCloseTo(0, 10);
    expect(v).toBeCloseTo(0.5 + 14 / 80, 10);
  });

  it.each([
    ['right', 1, 0.25],
    ['left', -1, 0.75],
  ])('stays at the visible edge when looking past it, %s', (_, side, edge) => {
    const at = (x: number) => body.lookAt(eye, { x: x * side, y: 0, z: -155 }).u;
    // From a finite distance slightly less than a quarter turn is visible.
    expect(Math.abs(at(15.1) - edge)).toBeLessThan(0.03);
    expect(Math.abs(at(60) - edge)).toBeLessThan(0.08);
    // No jump between just hitting and just missing.
    expect(Math.abs(at(15.07) - at(15.08))).toBeLessThan(0.01);
  });

  it('stays at the rim when looking above or below', () => {
    expect(body.lookAt(eye, { x: 0, y: 1, z: -1 }).v).toBe(1);
    expect(body.lookAt(eye, { x: 0, y: -1, z: -1 }).v).toBe(0);
  });

  it('maps points in order around and up, without a gap', () => {
    const places = Array.from({ length: 40 }, (_, i) => i / 40);
    const map = places.map((u) => cylinder.toMap(cylinder.toPoint({ part: 'body', u, v: 0.3 })));
    map.forEach(({ across, up }, i) => {
      expect(up).toBeCloseTo(map[0]?.up as number, 10);
      if (i > 0) expect(across).toBeGreaterThan(map[i - 1]?.across as number);
      expect(across).toBeGreaterThanOrEqual(0);
      expect(across).toBeLessThan(1);
    });
  });
});
