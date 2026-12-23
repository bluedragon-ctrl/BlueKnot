import type { SurfacePosition, Vec3 } from '../model/geometry.ts';
import type { InSpace, Network, NetworkNode, Section } from '../model/network.ts';
import { type RopeSpec, ropeWidth } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { cross, length, subtract } from '../shapes/vector.ts';
import { between, distanceBetween } from './route.ts';

/** Centre line of one rope. */
export interface RopeLine {
  readonly rope: string;
  /** x, y, z of each point in turn. */
  readonly points: Float64Array;
  readonly sections: readonly SectionLine[];
  /** Only for a rope with a loose end: each point's place along the path, as in `Crossing`. */
  readonly along?: Float64Array;
  /** Where strands were worked out in 3D. Elsewhere they follow from the centre line. */
  readonly space?: SpaceLine;
}

export interface SpaceLine {
  /** x, y, z of each strand, with as many points as the centre line. */
  readonly strands: readonly Float64Array[];
  /** 1 for each point where they are known. */
  readonly known: Uint8Array;
}

/** The part of a rope's line that belongs to one section. */
export interface SectionLine {
  readonly from: string;
  readonly to: string;
  /** Numbers of the first and last point. Neighbouring sections share a point. */
  readonly first: number;
  readonly last: number;
  /** How much rope the section contains: its laid length plus slack. Loose ends are extra. */
  readonly length: number;
}

/** Distance between neighbouring rope points, in centimetres. */
const SPACING = 1;
/** Ropes narrower than this, in centimetres, get closer points, to lie neatly side by side. */
const NARROW = 0.6;

/** How much closer the points of a narrow rope between knots are than those of a wider one. */
export function pointScale(rope: RopeSpec): number {
  return Math.min(1, ropeWidth(rope) / NARROW);
}

/**
 * Lays every rope straight between its nodes, resting on the surface.
 *
 * This is the starting position for the solver. It ignores slack and does not look for the
 * shortest path on shapes where a straight line in surface coordinates is not the shortest.
 */
export function layRopes(network: Network, part: ShapePart): RopeLine[] {
  const directions = nodeDirections(network, part);
  const lines = new Map<string, { points: number[]; sections: SectionLine[]; along: number[] }>();
  for (const section of network.sections) {
    const rope = network.ropes.get(section.rope) as RopeSpec;
    const line = lines.get(section.rope) ?? { points: [], sections: [], along: [] };
    lines.set(section.rope, line);

    const first = Math.max(0, line.points.length / 3 - 1);
    addSection(line, section, network, directions, rope, part);
    const last = line.points.length / 3 - 1;
    line.sections.push({
      from: section.from,
      to: section.to,
      first,
      last,
      length: pathLength(line.points, first, last) + section.slack,
    });
  }
  return [...lines].map(([rope, { points, sections, along }]) => {
    const line = { rope, points: Float64Array.from(points), sections };
    const loose = network.sections.find((s) => s.rope === rope && s.route);
    if (!loose) return line;
    return putInSpace({ ...line, along: Float64Array.from(along) }, loose.space);
  });
}

/** Moves a loose rope to where it lies in space, as far as that is known. */
function putInSpace(line: RopeLine & { along: Float64Array }, space: InSpace = []): RopeLine {
  const count = space.find((strands) => strands)?.length;
  if (count === undefined) return line;
  const { points, along, sections } = line;
  const strands = Array.from({ length: count }, () => points.slice());
  const known = new Uint8Array(along.length);
  for (let i = sections.at(-1)?.first ?? 0; i < along.length; i++) {
    // Only places have an entry, not the points between two of them.
    const here = space[along[i] as number];
    if (!here) continue;
    known[i] = 1;
    points.fill(0, i * 3, i * 3 + 3);
    here.forEach(({ x, y, z }, s) => {
      (strands[s] as Float64Array).set([x, y, z], i * 3);
      [x, y, z].forEach((value, axis) => {
        points[i * 3 + axis] = (points[i * 3 + axis] as number) + value / count;
      });
    });
  }
  return { ...line, space: { strands, known } };
}

/** A stretch of a line, from one point to another. */
export function cutLine(line: RopeLine, first: number, last: number): RopeLine {
  const cut = (points: Float64Array) => points.slice(first * 3, (last + 1) * 3);
  const { space } = line;
  return {
    ...line,
    points: cut(line.points),
    ...(space && {
      space: { strands: space.strands.map(cut), known: space.known.slice(first, last + 1) },
    }),
  };
}

/** Length of a rope line between two of its points. */
export function pathLength(points: ArrayLike<number>, first: number, last: number): number {
  let total = 0;
  for (let i = first * 3; i < last * 3; i += 3) {
    const x = (points[i + 3] as number) - (points[i] as number);
    const y = (points[i + 4] as number) - (points[i + 1] as number);
    const z = (points[i + 5] as number) - (points[i + 2] as number);
    total += Math.sqrt(x * x + y * y + z * z);
  }
  return total;
}

/** The point nearest to a place along the path of a loose rope. */
export function pointOfPlace({ along, points }: RopeLine, place: number): number {
  const next = along?.findIndex((at) => at >= place) ?? 0;
  if (!along || next <= 0) return next < 0 ? points.length / 3 - 1 : 0;
  const [before, after] = [along[next - 1] as number, along[next] as number];
  return place - before < after - place ? next - 1 : next;
}

function addSection(
  { points, along }: { points: number[]; along: number[] },
  section: Section,
  network: Network,
  directions: ReadonlyMap<string, Vec3>,
  rope: RopeSpec,
  part: ShapePart,
): void {
  const from = network.nodes.get(section.from) as NetworkNode;
  const to = network.nodes.get(section.to) as NetworkNode;
  const start = besideNode(from, directions.get(from.id) as Vec3, network, rope, part);
  const end = besideNode(to, directions.get(to.id) as Vec3, network, rope, part);

  // Wrapped rope has to bend over other ropes, so thin rope needs closer points.
  const spacing = section.route ? Math.min(SPACING, rope.thickness) : SPACING * pointScale(rope);
  const stops = [start, ...(section.route ?? []), end];
  stops.slice(1).forEach((stop, i) => {
    // Places in space are as close as they have to be.
    const isKnown = section.space?.[i] && section.space[i + 1];
    const apart = isKnown ? Number.POSITIVE_INFINITY : spacing;
    addStraight(points, stops[i] as SurfacePosition, stop, apart, rope, part);
    // Fixed sections before the loose end all count as its start.
    const added = points.length / 3 - along.length;
    const first = i === 0 && along.length === 0 ? 0 : 1;
    const count = added - 1 + first;
    for (let k = first; k <= count; k++) along.push(section.route ? i + k / count : 0);
  });
}

function addStraight(
  points: number[],
  start: SurfacePosition,
  end: SurfacePosition,
  spacing: number,
  rope: RopeSpec,
  part: ShapePart,
): void {
  const count = Math.max(1, Math.round(distanceBetween(part, start, end) / spacing));
  // Neighbouring stretches share a point, so only the first one adds its start.
  for (let i = points.length === 0 ? 0 : 1; i <= count; i++) {
    const surface = part.toPoint(between(start, end, i / count));
    const normal = part.normal(surface);
    const lift = rope.thickness / 2;
    points.push(
      surface.x + normal.x * lift,
      surface.y + normal.y * lift,
      surface.z + normal.z * lift,
    );
  }
}

/**
 * The way ropes run through each node, averaged over all sections that meet there.
 * Every rope of a knot uses the same direction, so they line up side by side.
 */
function nodeDirections(network: Network, part: ShapePart): Map<string, Vec3> {
  const directions = new Map<string, Vec3>();
  const add = (node: string, d: Vec3) => {
    const sum = directions.get(node) ?? { x: 0, y: 0, z: 0 };
    directions.set(node, { x: sum.x + d.x, y: sum.y + d.y, z: sum.z + d.z });
  };
  for (const { from, to } of network.sections) {
    const start = part.toPoint((network.nodes.get(from) as NetworkNode).at);
    const end = part.toPoint((network.nodes.get(to) as NetworkNode).at);
    add(from, subtract(end, start));
    add(to, subtract(end, start));
  }
  return directions;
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
