import type { SurfacePosition, Vec3 } from '../model/geometry.ts';
import type { Network, NetworkNode, Section } from '../model/network.ts';
import { type RopeSpec, ropeWidth } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';

/** Centre line of one rope: x, y, z of each point in turn. */
export interface RopeLine {
  readonly rope: string;
  readonly points: Float64Array;
}

/** Distance between neighbouring rope points, in centimetres. */
const SPACING = 1;

/**
 * Lays every rope straight between its nodes, resting on the surface.
 *
 * This is the starting position for the solver. It ignores slack and does not look for the
 * shortest path on shapes where a straight line in surface coordinates is not the shortest.
 */
export function layRopes(network: Network, part: ShapePart): RopeLine[] {
  const lines = new Map<string, number[]>();
  for (const section of network.sections) {
    const rope = network.ropes.get(section.rope) as RopeSpec;
    const points = lines.get(section.rope) ?? [];
    addSection(points, section, network, rope, part);
    lines.set(section.rope, points);
  }
  return [...lines].map(([rope, points]) => ({ rope, points: Float64Array.from(points) }));
}

function addSection(
  points: number[],
  section: Section,
  network: Network,
  rope: RopeSpec,
  part: ShapePart,
): void {
  const from = network.nodes.get(section.from) as NetworkNode;
  const to = network.nodes.get(section.to) as NetworkNode;
  const direction = subtract(part.toPoint(to.at), part.toPoint(from.at));
  const start = besideNode(from, direction, network, rope, part);
  const end = besideNode(to, direction, network, rope, part);

  // Go the shorter way round, also across the place where u jumps from 1 to 0.
  const turn = end.u - start.u - Math.round(end.u - start.u);
  const rise = end.v - start.v;
  const count = Math.max(
    1,
    Math.round(length(subtract(part.toPoint(end), part.toPoint(start))) / SPACING),
  );
  // Neighbouring sections share a point, so only the first one adds its start.
  for (let i = points.length === 0 ? 0 : 1; i <= count; i++) {
    const t = i / count;
    const surface = part.toPoint({ part: part.name, u: start.u + turn * t, v: start.v + rise * t });
    const normal = part.normal(surface);
    const lift = rope.thickness / 2;
    points.push(
      surface.x + normal.x * lift,
      surface.y + normal.y * lift,
      surface.z + normal.z * lift,
    );
  }
}

/** Ropes leave a knot side by side, so each one passes a little beside its centre. */
function besideNode(
  node: NetworkNode,
  direction: Vec3,
  network: Network,
  rope: RopeSpec,
  part: ShapePart,
): SurfacePosition {
  const widths = node.ropes.map((id) => ropeWidth(network.ropes.get(id) as RopeSpec));
  const index = node.ropes.indexOf(rope.id);
  const total = widths.reduce((sum, width) => sum + width, 0);
  const before = widths.slice(0, index).reduce((sum, width) => sum + width, 0);
  const offset = before + ropeWidth(rope) / 2 - total / 2;
  if (offset === 0) return node.at;

  const centre = part.toPoint(node.at);
  const right = cross(part.normal(centre), direction);
  const scale = offset / length(right);
  return part.toSurface({
    x: centre.x + right.x * scale,
    y: centre.y + right.y * scale,
    z: centre.z + right.z * scale,
  });
}

function subtract(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function length(a: Vec3): number {
  return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
}
