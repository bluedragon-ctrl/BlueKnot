/** Turns ropes as the app lays them into strands in space, and measures strands. */
import { type Scene, solveTie } from '../../src/app/tying.ts';
import type { Vec3 } from '../../src/model/geometry.ts';
import type { Section } from '../../src/model/network.ts';
import type { RopeSpec, Tie } from '../../src/model/tie.ts';
import type { ShapePart } from '../../src/shapes/shape.ts';
import { knotStrands } from '../../src/solver/inspect.ts';
import type { RopeLine } from '../../src/solver/layRopes.ts';
import { strandLines } from '../../src/solver/strands.ts';
import { isIgnored, lengthOf, nearest, type Ropes, SAME_BEND, type StrandInput } from './solver.ts';

const flatten = (points: readonly Vec3[]) =>
  Float64Array.from(points.flatMap(({ x, y, z }) => [x, y, z]));

/** Red rope is laid this thin at first, in centimetres, so that strands do not start inside each other. */
const THIN = 0.2;

/**
 * The ropes as tied, with the red one laid thin. The drawn route often leaves less room than thick
 * rope needs. The solver then lets it grow, while blue rope lying on it rises.
 *
 * With `blueMoves`, blue ropes can move between their knots, as far as their slack allows.
 */
export function liftThin(tie: Tie, part: ShapePart, blueMoves = false): StrandInput[] {
  const ropes = tie.ropes.map((rope) => (rope.id === 'P' ? { ...rope, thickness: THIN } : rope));
  const thin = solveTie({ ...tie, ropes }, part, new Map());
  const scene = solveTie(tie, part, new Map());
  const full = strandsOf(scene, part);
  const strands = strandsOf(thin, part).map((strand, i) => ({
    ...strand,
    growsTo: full[i] as StrandInput,
  }));
  if (!blueMoves) return strands;
  const knots = knotStrands(scene.network, part).map(({ name, points, thickness }, i) => ({
    name: `${name}.${i}`,
    points: flatten(points),
    thickness,
    fixed: true,
  }));
  const movable = strands.flatMap((strand) => {
    if (!strand.fixed) return [strand];
    const { sections } = scene.lines.find((l) => l.rope === strand.name.slice(0, 1)) as RopeLine;
    // Knots are drawn tight around their ropes, and sections of a rope meet in them.
    const names = sections.map((_, i) => `${strand.name}.${i}`);
    const ignores = new Set([...names, ...knots.map(({ name }) => name)]);
    return sections.map(({ first, last, length }, i) => {
      const cut = ({ points }: StrandInput) => Array.from(points).slice(first * 3, last * 3 + 3);
      const name = names[i] as string;
      return {
        ...strand,
        name,
        fixed: false,
        points: cut(strand),
        growsTo: { ...strand.growsTo, points: cut(strand.growsTo) },
        limit: length,
        ignores: new Set([...ignores].filter((other) => other !== name)),
      };
    });
  });
  return [...movable, ...knots];
}

/** All strands as they are drawn now. The blue ones stay where they are. */
export function strandsOf(scene: Scene, part: ShapePart): StrandInput[] {
  return scene.lines.flatMap((line) => {
    const rope = scene.network.ropes.get(line.rope) as RopeSpec;
    return strandLines(line, rope, part).map((points, i) => ({
      name: `${line.rope}${i}`,
      points: flatten(points),
      thickness: rope.thickness,
      fixed: !line.along,
    }));
  });
}

/** A scene that the app's own view can draw, with every strand as a rope of its own. */
export function sceneOf(strands: readonly StrandInput[], { network }: Scene): Scene {
  const ropes = new Map(network.ropes);
  const sections = [...network.sections].filter((section) => !section.route);
  const drawn = strands.filter(({ name }) => ropes.has(name.slice(0, 1)));
  const lines = drawn.map((strand) => {
    const { name, points, thickness } = strand;
    const rope = ropes.get(name.slice(0, 1)) as RopeSpec;
    ropes.set(name, { ...rope, id: name, thickness, strands: 1 });
    const section = network.sections.find((s) => s.rope === rope.id) as Section;
    if (isRed(strand)) sections.push({ ...section, rope: name, route: [] });
    return { rope: name, points: Float64Array.from(points), sections: [] };
  });
  return { network: { ...network, ropes, sections }, lines, flat: lines };
}

/** The rope being tied, not one that is there already. */
export const isRed = ({ fixed, limit }: StrandInput) => !fixed && limit === undefined;

export const strandsNow = (ropes: Ropes): StrandInput[] =>
  ropes.strands.map(({ name, thickness, fixed, limit, ignores }, i) => ({
    name,
    thickness,
    fixed,
    points: ropes.points(i),
    ...(limit !== undefined && { limit }),
    ...(ignores && { ignores }),
  }));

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
