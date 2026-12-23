import { describe, expect, it } from 'vitest';
import { bendRadius, keepRound, spreadEvenly } from './bend.ts';

describe('bends', () => {
  const radius = bendRadius({ id: 'P', strands: 2, thickness: 1, length: 100 });
  const free = () => true;

  it('opens a turn back to twice the radius', () => {
    // Two long legs, much too close together.
    const flat: number[] = [];
    for (let i = 0; i <= 20; i++) flat.push(0, 10 - i / 2, 0);
    for (let i = 0; i <= 20; i++) flat.push(0.5, i / 2, 0);
    const points = Float64Array.from(flat);
    for (let round = 0; round < 400; round++) {
      keepRound(points, 0, 41, radius, free, 0.1, round % 2 === 0);
      spreadEvenly(points, 0, 41, free, round % 2 === 0);
    }
    const x = Array.from({ length: 42 }, (_, i) => points[i * 3] as number);
    expect(Math.max(...x) - Math.min(...x)).toBeGreaterThan(2 * radius * 0.9);
  });

  it('leaves gentle bends and held points alone', () => {
    const wide = Float64Array.from({ length: 60 }, (_, i) => {
      const angle = Math.floor(i / 3) / 10;
      return [Math.cos(angle) * 2 * radius, Math.sin(angle) * 2 * radius, 0][i % 3] as number;
    });
    const copy = wide.slice();
    keepRound(copy, 0, 19, radius, free, 0.1);
    expect(copy).toEqual(wide);
    const sharp = Float64Array.of(0, 1, 0, 0, 0, 0, 0.1, 1, 0);
    const held = sharp.slice();
    keepRound(held, 0, 2, radius, () => false, 0.1);
    expect(held).toEqual(sharp);
  });
});
