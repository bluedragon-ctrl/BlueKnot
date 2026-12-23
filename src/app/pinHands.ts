/** Pinning the red rope as if by hand, for tests. */
import { expect } from 'vitest';
import type { SurfacePosition } from '../model/geometry.ts';
import type { Pin } from '../model/network.ts';
import { distanceBetween } from '../solver/route.ts';
import { cylinder, loose } from './handTying.ts';
import type { Tying } from './tying.ts';

export const pathOf = (tying: Tying) => loose(tying).route.path;
export const pinsOf = (tying: Tying) => loose(tying).pins ?? [];
export const placeAt = (tying: Tying, share: number) => Math.round(pathOf(tying).length * share);
/** The places a pin holds. */
export const held = (tying: Tying, { from, to }: Pin) => pathOf(tying).slice(from - 1, to);

/** Pins the rope between two shares of its path, with the mouse following the rope. */
export function pinStretch(tying: Tying, from: number, to: number) {
  const [first, last] = [placeAt(tying, from), placeAt(tying, to)];
  const path = pathOf(tying);
  const drag = tying.startDrag({ kind: 'pin', rope: 'P', place: first }, 0, false);
  for (let i = first; i <= last; i++) drag.moveTo(path[i - 1] as SurfacePosition);
  drag.finish();
}

export function expectSame(now: readonly SurfacePosition[], before: readonly SurfacePosition[]) {
  expect(now).toHaveLength(before.length);
  now.forEach((p, i) => {
    expect(distanceBetween(cylinder, p, before[i] as SurfacePosition)).toBeLessThan(1e-9);
  });
}
