import type { Vec3 } from '../model/geometry.ts';
import type { Network, NetworkNode } from '../model/network.ts';
import { type RopeSpec, ropeWidth } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { cross, length } from '../shapes/vector.ts';
import type { RopeLine } from './layRopes.ts';

/** A raised rope comes back down over this many times the height it was raised by. */
const RAMP = 5;

/** Something a rope can lie on: a line of points with one or more strands along it. */
interface Under {
  readonly points: Float64Array;
  readonly strands: number;
  readonly thickness: number;
}

/**
 * Raises wrapped ropes where they pass over others.
 *
 * What lies on top follows from the order of the steps: a wrapped rope lies over everything
 * fixed, over ropes wrapped before it, and over its own earlier turns. Other lines are returned
 * as they are.
 */
export function stackRopes(
  network: Network,
  part: ShapePart,
  lines: readonly RopeLine[],
): RopeLine[] {
  const loose = new Set(network.sections.filter((s) => s.route).map((s) => s.rope));
  const under = lines
    .filter((line) => !loose.has(line.rope))
    .map((line) => asUnder(line, network))
    .concat(knotFronts(network, part));
  return lines.map((line) => {
    if (!loose.has(line.rope)) return line;
    const raised = raise(line, under, network.ropes.get(line.rope) as RopeSpec, part);
    under.push(asUnder(raised, network));
    return raised;
  });
}

function asUnder(line: RopeLine, network: Network): Under {
  const { strands, thickness } = network.ropes.get(line.rope) as RopeSpec;
  return { points: line.points, strands, thickness };
}

function raise(line: RopeLine, under: readonly Under[], rope: RopeSpec, part: ShapePart): RopeLine {
  const { thickness, strands } = rope;
  const points = line.points.slice();
  const count = points.length / 3;
  const own: Under = { points, strands, thickness };
  const lifted = new Float64Array(count);
  // Rope this close behind a point is the same stretch, not an earlier turn.
  const sameStretch = Math.max(4, 6 * thickness);
  const travelled = new Float64Array(count);
  for (let i = 1; i < count; i++) {
    travelled[i] = (travelled[i - 1] as number) + gap(points, i - 1, i);
  }

  const liftTo = (index: number, height: number) => {
    const extra = height - (lifted[index] as number);
    if (extra <= 0) return;
    lifted[index] = height;
    const { x, y, z } = part.normal(read(line.points, index));
    points[index * 3] = (points[index * 3] as number) + x * extra;
    points[index * 3 + 1] = (points[index * 3 + 1] as number) + y * extra;
    points[index * 3 + 2] = (points[index * 3 + 2] as number) + z * extra;
  };

  let earlier = 0;
  for (let i = 0; i < count; i++) {
    const at = travelled[i] as number;
    while (at - (travelled[earlier + 1] as number) > sameStretch) earlier++;

    const point = read(line.points, i);
    const normal = part.normal(point);
    let top = Number.NEGATIVE_INFINITY;
    for (const other of under) {
      top = Math.max(top, restingHeight(point, normal, rope, other, other.points.length / 3, part));
    }
    top = Math.max(top, restingHeight(point, normal, rope, own, earlier + 1, part));
    const height = top - thickness / 2;
    if (height <= 0) continue;

    liftTo(i, height);
    const reach = RAMP * height;
    for (const way of [-1, 1]) {
      for (let k = i + way; k >= 0 && k < count; k += way) {
        const near = 1 - Math.abs((travelled[k] as number) - at) / reach;
        if (near <= 0) break;
        liftTo(k, height * near * near);
      }
    }
  }
  return { ...line, points };
}

/** How high a rope's centre must be at `point` to lie on the first `count` points of another. */
function restingHeight(
  point: Vec3,
  normal: Vec3,
  rope: RopeSpec,
  { points, strands, thickness }: Under,
  count: number,
  part: ShapePart,
): number {
  const touching = (rope.thickness + thickness) / 2;
  const reach = ropeWidth(rope) / 2 + (strands * thickness) / 2;
  // Points can be up to a few centimetres apart in every direction, so stay on the safe side.
  const far = reach + 4;
  let top = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < count - 1; i++) {
    const ax = (points[i * 3] as number) - point.x;
    const ay = (points[i * 3 + 1] as number) - point.y;
    const az = (points[i * 3 + 2] as number) - point.z;
    if (Math.abs(ay) > far || Math.abs(ax) > far || Math.abs(az) > far) continue;

    // Distance to this piece of rope, looking straight down onto the surface.
    const a = flatten({ x: ax, y: ay, z: az }, normal);
    const b = flatten(
      {
        x: (points[i * 3 + 3] as number) - point.x,
        y: (points[i * 3 + 4] as number) - point.y,
        z: (points[i * 3 + 5] as number) - point.z,
      },
      normal,
    );
    const along = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
    const size = along.x * along.x + along.y * along.y + along.z * along.z;
    const t =
      size > 0
        ? Math.min(Math.max(-(a.x * along.x + a.y * along.y + a.z * along.z) / size, 0), 1)
        : 0;
    const beside = length({ x: a.x + along.x * t, y: a.y + along.y * t, z: a.z + along.z * t });
    if (beside >= reach) continue;

    // The highest contact between any two strands decides.
    let contact = -1;
    for (let mine = 0; mine < rope.strands; mine++) {
      for (let theirs = 0; theirs < strands; theirs++) {
        const offset =
          beside +
          (mine - (rope.strands - 1) / 2) * rope.thickness -
          (theirs - (strands - 1) / 2) * thickness;
        const inside = touching * touching - offset * offset;
        if (inside > 0) contact = Math.max(contact, Math.sqrt(inside));
      }
    }
    if (contact < 0) continue;
    const from = part.distance(read(points, i));
    const to = part.distance(read(points, i + 1));
    top = Math.max(top, from + (to - from) * t + contact);
  }
  return top;
}

/** The turns across the front of each knot, which wrapped ropes have to pass over. */
function knotFronts(network: Network, part: ShapePart): Under[] {
  return [...network.nodes.values()]
    .filter((node) => node.kind === 'knot')
    .flatMap((node: NetworkNode) => {
      const ropes = node.ropes.map((id) => network.ropes.get(id) as RopeSpec);
      const thickness = Math.max(...ropes.map((rope) => rope.thickness));
      const half = ropes.reduce((sum, rope) => sum + ropeWidth(rope), 0) / 2;
      const centre = part.toPoint(node.at);
      const out = part.normal(centre);
      // Knots are drawn upright, so their turns run sideways.
      const side = cross({ x: 0, y: 1, z: 0 }, out);
      const height = 1.5 * thickness;
      return [-1, 0, 1].map((turn) => ({
        strands: 1,
        thickness,
        points: Float64Array.from(
          [-half, 0, half].flatMap((x) => [
            centre.x + side.x * x + out.x * height,
            centre.y + turn * thickness,
            centre.z + side.z * x + out.z * height,
          ]),
        ),
      }));
    });
}

function read(points: Float64Array, index: number): Vec3 {
  const i = index * 3;
  return { x: points[i] as number, y: points[i + 1] as number, z: points[i + 2] as number };
}

function gap(points: Float64Array, a: number, b: number): number {
  const p = read(points, a);
  const q = read(points, b);
  return length({ x: q.x - p.x, y: q.y - p.y, z: q.z - p.z });
}

/** Removes the part of a direction that points away from the surface. */
function flatten(v: Vec3, normal: Vec3): Vec3 {
  const up = v.x * normal.x + v.y * normal.y + v.z * normal.z;
  return { x: v.x - normal.x * up, y: v.y - normal.y * up, z: v.z - normal.z * up };
}
