import { describe, expect, it } from 'vitest';
import type { SurfacePosition } from '../model/geometry.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { distanceBetween } from '../solver/route.ts';
import {
  crossings,
  cylinder,
  HOOK,
  line,
  loose,
  ON_TOP,
  ropeUsed,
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
    // The left blue rope is centred one strand left of the middle.
    const left = Math.min(...toPoints(line(tying, 'P')).map((p) => p.x));
    expect(left).toBeLessThan(-2.3 * thickness);
    expect(left).toBeGreaterThan(-3.6 * thickness);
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

  it('leaves the blue ropes where they were along the surface', () => {
    const tying = make(HOOK);
    const flat = tying.scene.flat.slice(0, 2).map((l) => l.points);
    tighten(tying);
    expect(tying.scene.flat.slice(0, 2).map((l) => l.points)).toEqual(flat);
  });
});
