import type { Vec3 } from '../model/geometry.ts';
import type { ShapePart } from '../shapes/shape.ts';

/** Where two lines cross, as lengths along both. */
interface Meet {
  readonly at: number;
  readonly with: number;
  /** Side of the second line that the first one is on afterwards. */
  readonly side: 1 | -1;
  readonly under: boolean;
}

/** A loop of the rope pulled through another loop of it. */
export interface Threaded<M> {
  /** The crossings with both sides of the other loop. */
  readonly meets: readonly M[];
  /** Where it is beyond the far side. */
  readonly from: number;
  readonly to: number;
}

/**
 * Finds loops of a rope pulled through another loop of it: over one side of that loop and under
 * the other, or the other way round. In a tight knot, other crossings can come between those of
 * one side, so all within `size` of each other are compared. Both sides can be crossed at almost the
 * same place there, in either order, so `slack` is how far the order may be wrong. `own` are the
 * rope's crossings with itself.
 */
export function findThreaded<M extends Meet>(
  own: readonly M[],
  size: number,
  slack = 0,
): Threaded<M>[] {
  // Either the later or the earlier part of the rope can be the loop pulled through.
  return [true, false].flatMap((isLater) => {
    const sorted = own
      .map((meet) => ({
        meet,
        through: isLater ? meet.at : meet.with,
        across: isLater ? meet.with : meet.at,
      }))
      .sort((a, b) => a.across - b.across);
    // Both crossings with one side of the other loop lie close together there.
    const pairs = sorted.flatMap((b, i) =>
      sorted.slice(0, i).flatMap((a, k) => {
        const from = Math.min(a.through, b.through);
        const to = Math.max(a.through, b.through);
        const apart = b.across - a.across;
        const isLoop =
          (k === i - 1 || apart < size) &&
          a.meet.under === b.meet.under &&
          a.meet.side !== b.meet.side &&
          to - from > apart;
        return isLoop ? [{ meets: [a.meet, b.meet], under: a.meet.under, from, to }] : [];
      }),
    );
    return pairs.flatMap((outer) =>
      pairs
        .filter(
          (p) => p.from > outer.from - slack && p.to < outer.to + slack && p.under !== outer.under,
        )
        .map(({ meets, from, to }) => ({
          meets: [...outer.meets, ...meets],
          from: Math.max(from, outer.from),
          to: Math.min(to, outer.to),
        })),
    );
  });
}

/** Points on the flat map of the surface: across and up in turn. */
export function mapPoints(points: Float64Array, part: ShapePart): Float64Array {
  const map = new Float64Array((points.length / 3) * 2);
  for (let i = 0; i < points.length / 3; i++) {
    const { across, up } = part.toMap(read(points, i));
    map[i * 2] = across;
    map[i * 2 + 1] = up;
  }
  return map;
}

/** Which side of a piece of line a point is on, on the map: positive is left. */
export function sideOf(
  line: Float64Array,
  piece: number,
  points: Float64Array,
  index: number,
): number {
  const x = line[piece * 2] as number;
  const y = line[piece * 2 + 1] as number;
  // The shorter way round.
  const around = (across: number) => across - x - Math.round(across - x);
  const dx = around(line[piece * 2 + 2] as number);
  const dy = (line[piece * 2 + 3] as number) - y;
  return dx * ((points[index * 2 + 1] as number) - y) - dy * around(points[index * 2] as number);
}

function read(points: Float64Array, i: number): Vec3 {
  return {
    x: points[i * 3] as number,
    y: points[i * 3 + 1] as number,
    z: points[i * 3 + 2] as number,
  };
}
