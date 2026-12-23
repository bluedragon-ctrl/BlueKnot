/** Measures strands in space: how deep they are inside each other, and how sharply they bend. For tests and tools. */
import type { Vec3 } from '../model/geometry.ts';
import type { RopeSpec } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { knotStrands } from '../solver/inspect.ts';
import { isIgnored, lengthOf, nearest, SAME_BEND, type StrandInput } from '../solver/ropes3d.ts';
import { strandLines } from '../solver/strands.ts';
import { isRed } from './strandIdentity.ts';
import type { Scene } from './tying.ts';

const flatten = (points: readonly Vec3[]) =>
  Float64Array.from(points.flatMap(({ x, y, z }) => [x, y, z]));

/**
 * All strands as they are drawn, for measuring. As when tightening, blue strands do not count as
 * touching themselves or the knots that hold them.
 */
export function strandsOnScreen({ network, lines }: Scene, part: ShapePart): StrandInput[] {
  const knots = knotStrands(network, part).map(({ name, points, thickness }, i) => ({
    name: `${name}.${i}`,
    points: flatten(points),
    thickness,
    fixed: true,
  }));
  const ropes = lines.flatMap((line) => {
    const rope = network.ropes.get(line.rope) as RopeSpec;
    return strandLines(line, rope, part).map((points, i): StrandInput => {
      const name = `${line.rope}${i}`;
      const strand = { name, points: flatten(points), thickness: rope.thickness };
      if (line.along) return strand;
      return { ...strand, limit: 0, ignores: new Set([name, ...knots.map((k) => k.name)]) };
    });
  });
  return [...ropes, ...knots];
}

/** How deep strands are inside each other, in parts of a thickness. Fixed ones among themselves do not count. */
export function deepest(strands: readonly StrandInput[]): number {
  let worst = 0;
  strands.forEach((a, i) => {
    strands.slice(i).forEach((b) => {
      if ((a.fixed && b.fixed) || isIgnored(a, b)) return;
      worst = Math.max(worst, between(a, b));
    });
  });
  return worst;
}

function between(a: StrandInput, b: StrandInput): number {
  const n = a.points.length / 3;
  const m = b.points.length / 3;
  const all = new Float64Array(a.points.length + b.points.length);
  all.set(Array.from(a.points));
  all.set(Array.from(b.points), a.points.length);
  const touching = (a.thickness + b.thickness) / 2;
  const out = new Float64Array(6);
  const passed = [0];
  for (let i = 1; i < n; i++) passed.push((passed[i - 1] as number) + lengthOf(all, i - 1, 2));
  let worst = 0;
  for (let i = 0; i < n - 1; i++) {
    for (let j = a === b ? i + 2 : 0; j < m - 1; j++) {
      if (a === b) {
        const apart = (passed[j] as number) - (passed[i + 1] as number);
        if (apart < SAME_BEND * a.thickness) continue;
      }
      if (Math.abs((all[i * 3 + 1] as number) - (all[(n + j) * 3 + 1] as number)) > 4) continue;
      nearest(all, i, n + j, out, 0);
      worst = Math.max(worst, (touching - (out[5] as number)) / touching);
    }
  }
  return worst;
}

/** The smallest radius of the bends, in thicknesses, measured over about one thickness. */
export function sharpest(strands: readonly StrandInput[]): number {
  let least = Number.POSITIVE_INFINITY;
  for (const strand of strands) {
    if (!isRed(strand)) continue;
    const { points, thickness } = strand;
    const count = points.length / 3;
    const spacing = lengthOf(points, 0, count) / (count - 1);
    const reach = Math.max(1, Math.round(thickness / 2 / spacing));
    for (let i = reach; i < count - reach; i++) {
      const at = (k: number, axis: number) => points[k * 3 + axis] as number;
      const side = (p: number, q: number) =>
        Math.hypot(at(p, 0) - at(q, 0), at(p, 1) - at(q, 1), at(p, 2) - at(q, 2));
      const [a, b, c] = [side(i - reach, i), side(i, i + reach), side(i - reach, i + reach)];
      const s = (a + b + c) / 2;
      const area = Math.sqrt(Math.max(0, s * (s - a) * (s - b) * (s - c)));
      if (area > 1e-9) least = Math.min(least, (a * b * c) / (4 * area) / thickness);
    }
  }
  return least;
}
