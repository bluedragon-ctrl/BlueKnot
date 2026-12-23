import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../model/geometry.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import {
  AROUND_BLUE,
  crossings,
  HITCH,
  highest,
  line,
  OVERHAND,
  START,
  strands,
  tighten,
  toPoints,
  tyingWith,
  type wrap,
} from './handTying.ts';

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  const make = (places: Parameters<typeof wrap>[1]) => tyingWith(thickness, places);

  it.each([
    ['hitch', HITCH],
    ['overhand knot', OVERHAND],
    ['overhand knot around the blue ropes', AROUND_BLUE],
  ])('never unties a %s', (_name, places) => {
    const tying = make(places);
    const before = crossings(tying).sort();
    expect(before).toContain('P over');
    const state = tighten(tying);
    expect(state.amount).toBeGreaterThan(5);
    expect(crossings(tying).sort()).toEqual(before);
    // Nothing is pushed far off the object.
    expect(highest(tying)).toBeLessThan(6.5 * thickness);
  });

  it('lays partly overlapping turns side by side', () => {
    // The second turn comes back half a rope's width below the first.
    const drop = thickness / 80;
    const tying = make([START, [-0.4, 0.8], [-1.4, 0.8 - drop], [-1.8, 0.8 - 1.5 * drop]]);
    tighten(tying);
    const points = toPoints(line(tying, 'P'));
    let travelled = 0;
    const along = points.map((p, i) => {
      const q = points[Math.max(i - 1, 0)] as Vec3;
      travelled += Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
      return travelled;
    });
    let nearest = Number.POSITIVE_INFINITY;
    points.forEach((p, i) => {
      points.forEach((q, k) => {
        if ((along[i] as number) - (along[k] as number) < 40) return;
        nearest = Math.min(nearest, Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z));
      });
    });
    expect(nearest).toBeGreaterThan(strands.loose * thickness * 0.95);
  });
});
