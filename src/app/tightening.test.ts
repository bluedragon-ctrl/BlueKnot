import { describe, expect, it } from 'vitest';
import type { SurfacePosition, Vec3 } from '../model/geometry.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { distanceBetween } from '../solver/route.ts';
import {
  crossings,
  cylinder,
  DEEPEST,
  flat,
  gap,
  HOOK,
  line,
  loose,
  ON_TOP,
  overlap,
  ropeUsed,
  START,
  strands,
  TOUCHING,
  tighten,
  toPoints,
  tyingWith,
  WRAP,
  type wrap,
} from './handTying.ts';

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  const make = (places: Parameters<typeof wrap>[1]) => tyingWith(thickness, places);

  it('shortens a wrap, with both ends where they were', () => {
    const tying = make(WRAP);
    const before = { used: ropeUsed(tying), route: loose(tying).route, rows: crossings(tying) };
    const state = tighten(tying);
    expect(state.tight).toBe(true);
    // Counted from when the rope has its full thickness, by when it is a little shorter already.
    expect(state.amount).toBeGreaterThan(1.5);
    expect(before.used - ropeUsed(tying)).toBeGreaterThan(1.5);
    expect(state.turns).toBeCloseTo(2.5, 1);
    expect(loose(tying).route.start).toEqual(before.route.start);
    expect(loose(tying).route.path.at(-1)).toEqual(before.route.path.at(-1));
    expect(crossings(tying)).toEqual(before.rows);
    expect(state.left).toBeCloseTo(600 - ropeUsed(tying), 6);
  });

  it('keeps a hook, and makes it snug', () => {
    const tying = make(HOOK);
    const before = crossings(tying);
    tighten(tying);
    // Thin blue ropes can roll over each other and swap sides, so their order may change.
    expect(crossings(tying).sort()).toEqual([...before].sort());
    expect(before).toEqual(['R over', 'L over', 'L under', 'R under']);
    // How far it reaches past the left blue rope, which gives way. Touching is 1.
    const blue = toPoints(flat(tying, 'L'));
    const past = toPoints(flat(tying, 'P')).flatMap((p) => {
      const away = blue.map((q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z));
      const nearest = blue[away.indexOf(Math.min(...away))] as Vec3;
      return p.x < nearest.x ? [Math.min(...away)] : [];
    });
    expect(Math.max(...past)).toBeGreaterThan(0.65 * TOUCHING * thickness);
    // Rope narrower than 8 mm does not bend more sharply than rope of that width.
    expect(Math.max(...past)).toBeLessThan(Math.max(1.3 * TOUCHING * thickness, 0.65));
  });

  it('lets a loop that only lies on top slide away', () => {
    const tying = make(ON_TOP);
    expect(crossings(tying)).toHaveLength(4);
    tighten(tying);
    expect(crossings(tying)).toEqual([]);
    const { start, path } = loose(tying).route;
    const straight = distanceBetween(cylinder, start, path.at(-1) as SurfacePosition);
    expect(ropeUsed(tying)).toBeLessThan(straight * 1.03);
  });

  it('hardly moves the blue ropes when nothing is hooked on them', () => {
    for (const places of [WRAP, ON_TOP]) {
      const tying = make(places);
      const blue = tying.scene.flat.slice(0, 2).map((l) => l.points);
      tighten(tying);
      // The red rope lies on them and pushes them a little, a doubled one on single blue ropes most.
      tying.scene.flat.slice(0, 2).forEach(({ points }, i) => {
        expect(gap(points, blue[i] as Float64Array)).toBeLessThan(0.35);
      });
    }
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
    // The strands of a doubled rope can lean a little, which brings the centre lines closer.
    expect(nearest).toBeGreaterThan(strands.loose * thickness * 0.9);
    expect(overlap(tying)).toBeLessThan(DEEPEST);
  });
});
