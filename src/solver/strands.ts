import type { Vec3 } from '../model/geometry.ts';
import type { RopeSpec } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { cross, length, subtract } from '../shapes/vector.ts';
import type { RopeLine } from './layRopes.ts';

/** Centre lines of a rope's strands, as they are drawn. They have as many points as the rope. */
export function strandLines(line: RopeLine, rope: RopeSpec, part: ShapePart): Vec3[][] {
  const count = line.points.length / 3;
  const centre = Array.from({ length: count }, (_, i) => read(line.points, i));
  const sideways = centre.map((point, i) => {
    const next = centre[Math.min(i + 1, count - 1)] as Vec3;
    const previous = centre[Math.max(i - 1, 0)] as Vec3;
    const across = cross(part.normal(point), subtract(next, previous));
    const by = 1 / (length(across) || 1);
    return { x: across.x * by, y: across.y * by, z: across.z * by };
  });
  const sides = sidesOf(line, rope, sideways);
  return Array.from({ length: rope.strands }, (_, strand) => {
    const own = line.space?.strands[strand];
    // Moves the rope's centre line sideways along the surface to get one strand.
    const offset = (strand - (rope.strands - 1) / 2) * rope.thickness;
    return centre.map((point, i) => {
      if (own && line.space?.known[i]) return read(own, i);
      const way = sideways[i] as Vec3;
      const by = offset * (sides?.[i] ?? 1);
      return { x: point.x + way.x * by, y: point.y + way.y * by, z: point.z + way.z * by };
    });
  });
}

/**
 * Which way round both strands lie at each point. In space they can swap sides, and rope laid after
 * that goes on the same way. Before the first known place it goes the way it does there.
 */
function sidesOf(
  { space }: RopeLine,
  { strands }: RopeSpec,
  sideways: readonly Vec3[],
): number[] | undefined {
  const [first, second] = space?.strands ?? [];
  if (!space || !first || !second || strands !== 2) return undefined;
  const at = (i: number) => {
    const { x, y, z } = subtract(read(second, i), read(first, i));
    const way = sideways[i] as Vec3;
    return x * way.x + y * way.y + z * way.z < 0 ? -1 : 1;
  };
  let side = at(Math.max(0, space.known.indexOf(1)));
  return sideways.map((_, i) => {
    if (space.known[i]) side = at(i);
    return side;
  });
}

function read(points: Float64Array, i: number): Vec3 {
  return {
    x: points[i * 3] as number,
    y: points[i * 3 + 1] as number,
    z: points[i * 3 + 2] as number,
  };
}
