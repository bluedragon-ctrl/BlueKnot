/** Turns ropes as the app lays them into strands in space, for the tools here. */
import { isRed } from '../../src/app/strandIdentity.ts';
import type { Scene } from '../../src/app/tying.ts';
import type { Section } from '../../src/model/network.ts';
import type { RopeSpec } from '../../src/model/tie.ts';
import type { ShapePart } from '../../src/shapes/shape.ts';
import { liftRopes } from '../../src/solver/lift3d.ts';
import type { Ropes, StrandInput } from '../../src/solver/ropes3d.ts';

export { deepest, sharpest } from '../../src/app/strandLooks.ts';

/** The strands that Tighten starts with. New rope starts thin there, and grows. */
export function liftScene({ network, flat }: Scene, part: ShapePart): readonly StrandInput[] {
  const others = flat.filter((line) => !line.along);
  return liftRopes({ network, part, rope: 'P', others }).strands;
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
