import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../model/geometry.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { createCylinder } from './cylinder.ts';
import { knots } from './knots.ts';

const RADIUS = 15;
const cylinder = createCylinder(RADIUS, 80);
const thicknesses = Object.entries(ROPE_THICKNESS);
const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Two doubled ropes, a single and a doubled one, and two single ones. */
const counts = [4, 3, 2];
const cases = counts.flatMap((count) =>
  thicknesses.map(([name, thickness]) => ({ count, name, thickness })),
);

describe.each(Object.entries(knots))('%s knot', (_, path) => {
  describe.each(cases)('around $count strands at $name thickness', ({ count, thickness }) => {
    // Strands side by side on the cylinder, seen from above.
    const strands = Array.from({ length: count }, (_, n) => {
      const i = n - (count - 1) / 2;
      const angle = (i * thickness) / (RADIUS + thickness / 2);
      const fromAxis = RADIUS + thickness / 2;
      return { x: Math.sin(angle) * fromAxis, z: Math.cos(angle) * fromAxis };
    });
    const line = path({ width: count * thickness, thickness }).map(({ x, y, z }) => ({
      x,
      y,
      z: z + RADIUS + thickness / 2,
    }));
    const visible = line.filter((point) => cylinder.distance(point) > 0);
    const gap = (point: Vec3, strand: { x: number; z: number }) =>
      Math.hypot(point.x - strand.x, point.z - strand.z);

    it('does not cut into the ropes it holds', () => {
      for (const point of visible) {
        for (const strand of strands) {
          // Up to a tenth of a strand is allowed, as rope gives a little when tied tightly.
          expect(gap(point, strand)).toBeGreaterThan(thickness * 0.9);
        }
      }
    });

    it('lies tightly on every rope', () => {
      for (const strand of strands) {
        const closest = Math.min(...visible.map((point) => gap(point, strand)));
        expect(closest).toBeLessThan(thickness * 1.15);
      }
    });

    it('does not cut into itself', () => {
      line.forEach((a, i) => {
        // Points close together along the rope are naturally near each other.
        let travelled = 0;
        for (let j = i + 1; j < line.length; j++) {
          travelled += distance(line[j - 1] as Vec3, line[j] as Vec3);
          if (travelled < 3 * thickness) continue;
          expect(distance(a, line[j] as Vec3)).toBeGreaterThan(thickness * 0.95);
        }
      });
    });

    it('hides both ends inside the object', () => {
      for (const end of [line[0], line.at(-1)]) {
        expect(cylinder.distance(end as Vec3)).toBeLessThan(0);
      }
    });

    it('has no sharp jumps', () => {
      line.slice(1).forEach((point, i) => {
        expect(distance(point, line[i] as Vec3)).toBeLessThan(thickness / 2);
      });
    });
  });
});
