/** Turns ropes as the app lays them into strands in space, for the tools here. */
import { isRed } from '../../src/app/strandIdentity.ts';
import type { Scene } from '../../src/app/tying.ts';
import type { Vec3 } from '../../src/model/geometry.ts';
import type { Section } from '../../src/model/network.ts';
import type { RopeSpec } from '../../src/model/tie.ts';
import type { ShapePart } from '../../src/shapes/shape.ts';
import { liftRopes } from '../../src/solver/lift3d.ts';
import type { Ropes, StrandInput } from '../../src/solver/ropes3d.ts';
import { strandLines } from '../../src/solver/strands.ts';

export { deepest, sharpest } from '../../src/app/strandLooks.ts';

const flatten = (points: readonly Vec3[]) =>
  Float64Array.from(points.flatMap(({ x, y, z }) => [x, y, z]));

/** The strands that Tighten starts with. New rope starts thin there, and grows. */
export function liftScene({ network, flat }: Scene, part: ShapePart): readonly StrandInput[] {
  const others = flat.filter((line) => !line.along);
  return liftRopes({ network, part, rope: 'P', others }).strands;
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

export const strandsNow = (ropes: Ropes): StrandInput[] =>
  ropes.strands.map(({ name, thickness, fixed, limit, ignores, partner }, i) => ({
    name,
    thickness,
    fixed,
    points: ropes.points(i),
    ...(limit !== undefined && { limit }),
    ...(ignores && { ignores }),
    ...(partner !== undefined && { partner }),
  }));
