import { describe, expect, it } from 'vitest';
import type { SurfacePosition, Vec3 } from '../model/geometry.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { distanceBetween } from '../solver/route.ts';
import {
  crossings,
  cylinder,
  flat,
  HOOK,
  loose,
  ON_TOP,
  ropeUsed,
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
    expect(state.amount).toBeGreaterThan(3);
    expect(before.used - ropeUsed(tying)).toBeGreaterThan(3);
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
    expect(crossings(tying)).toEqual(before);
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

  it('leaves the blue ropes where they were when nothing is hooked on them', () => {
    for (const places of [WRAP, ON_TOP]) {
      const tying = make(places);
      const blue = tying.scene.flat.slice(0, 2).map((l) => l.points);
      tighten(tying);
      expect(tying.scene.flat.slice(0, 2).map((l) => l.points)).toEqual(blue);
    }
  });
});
