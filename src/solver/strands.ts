import type { Vec3 } from '../model/geometry.ts';
import type { RopeSpec } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { cross, length, subtract } from '../shapes/vector.ts';
import type { RopeLine } from './layRopes.ts';

/** Centre lines of a rope's strands, as they are drawn. They have as many points as the rope. */
export function strandLines(line: RopeLine, rope: RopeSpec, part: ShapePart): Vec3[][] {
  return Array.from({ length: rope.strands }, (_, strand) =>
    strandPoints(line, (strand - (rope.strands - 1) / 2) * rope.thickness, part),
  );
}

/** Moves the rope's centre line sideways along the surface to get one strand. */
function strandPoints({ points }: RopeLine, offset: number, part: ShapePart): Vec3[] {
  const centre = Array.from({ length: points.length / 3 }, (_, i) => ({
    x: points[i * 3] as number,
    y: points[i * 3 + 1] as number,
    z: points[i * 3 + 2] as number,
  }));
  return centre.map((point, i) => {
    const next = centre[Math.min(i + 1, centre.length - 1)] as Vec3;
    const previous = centre[Math.max(i - 1, 0)] as Vec3;
    const sideways = cross(part.normal(point), subtract(next, previous));
    const by = offset / (length(sideways) || 1);
    return {
      x: point.x + sideways.x * by,
      y: point.y + sideways.y * by,
      z: point.z + sideways.z * by,
    };
  });
}
