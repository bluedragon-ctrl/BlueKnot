import type { SurfacePosition, Vec3 } from '../model/geometry.ts';
import type { Network } from '../model/network.ts';
import type { RopeSpec } from '../model/tie.ts';
import { wrapKnot } from '../shapes/knots.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { cross, length, subtract } from '../shapes/vector.ts';
import { crossingPieces, mix } from './crossings.ts';
import type { RopeLine } from './layRopes.ts';
import { isUnder, knotSize, laidCrossings, sameStretch } from './stackRopes.ts';
import { strandLines } from './strands.ts';

/** Two strands that cut into each other. */
export interface Overlap {
  /** Ropes, or knots by the name of their node. */
  readonly between: readonly [string, string];
  /** How far they are inside each other, compared to the thickness of a strand. 0 is touching. */
  readonly depth: number;
  readonly point: Vec3;
  readonly at: SurfacePosition;
}

/** A crossing where the rope that should be on top is drawn below. */
export interface WrongOrder {
  readonly rope: string;
  readonly other: string;
  /** Whether the stored order says that `rope` passes under. */
  readonly under: boolean;
  readonly point: Vec3;
  readonly at: SurfacePosition;
}

export interface Findings {
  /** Deepest first, one for each place. */
  readonly overlaps: readonly Overlap[];
  readonly wrongOrder: readonly WrongOrder[];
}

/** Shallower overlaps are not visible, compared to the thickness of a strand. */
const VISIBLE = 0.05;

export interface Strand {
  readonly name: string;
  readonly points: readonly Vec3[];
  readonly thickness: number;
  readonly travelled: readonly number[];
  readonly kind: 'knot' | 'loose' | 'fixed';
  /** Its own rope this close along it is not compared. */
  readonly stretch: number;
}

/** Measures what looks wrong in the ropes as drawn. It only looks, and changes nothing. */
export function inspectRopes(
  network: Network,
  lines: readonly RopeLine[],
  part: ShapePart,
): Findings {
  return {
    overlaps: findOverlaps(network, lines, part),
    wrongOrder: findWrongOrder(network, lines, part),
  };
}

function findOverlaps(network: Network, lines: readonly RopeLine[], part: ShapePart): Overlap[] {
  const strands = [
    ...lines.flatMap((line) => {
      const rope = network.ropes.get(line.rope) as RopeSpec;
      return strandLines(line, rope, part).map((points) =>
        asStrand(
          line.rope,
          points,
          rope.thickness,
          line.along ? 'loose' : 'fixed',
          sameStretch(rope),
        ),
      );
    }),
    ...knotStrands(network, part),
  ];
  const hits: Omit<Overlap, 'at'>[] = [];
  strands.forEach((a, i) => {
    for (const b of strands.slice(i)) {
      // A knot is drawn tight around the fixed ropes it holds.
      if (a.kind !== 'loose' && b.kind === 'knot') continue;
      compare(a, b, hits);
    }
  });
  hits.sort((a, b) => b.depth - a.depth);

  // Every place is found many times, by neighbouring pieces and by both strands.
  const kept: Omit<Overlap, 'at'>[] = [];
  for (const hit of hits) {
    const rope = network.ropes.get(hit.between[0]) as RopeSpec;
    const near = 3 * rope.strands * rope.thickness;
    const isSame = (other: Omit<Overlap, 'at'>) =>
      other.between[0] === hit.between[0] &&
      other.between[1] === hit.between[1] &&
      length(subtract(other.point, hit.point)) < near;
    if (!kept.some(isSame)) kept.push(hit);
  }
  return kept.map((hit) => ({ ...hit, at: part.toSurface(hit.point) }));
}

/** Compares every piece of one strand with every piece of another. */
function compare(a: Strand, b: Strand, hits: Omit<Overlap, 'at'>[]): void {
  const touching = (a.thickness + b.thickness) / 2;
  const stretch = a.name === b.name ? a.stretch : 0;
  for (let i = 0; i < a.points.length - 1; i++) {
    const a1 = a.points[i] as Vec3;
    const a2 = a.points[i + 1] as Vec3;
    const reach = touching + length(subtract(a2, a1));
    for (let k = a === b ? i + 1 : 0; k < b.points.length - 1; k++) {
      const b1 = b.points[k] as Vec3;
      // Quick test first, as nearly all pieces are far apart.
      const far = reach + (b.travelled[k + 1] as number) - (b.travelled[k] as number);
      if (Math.abs(a1.x - b1.x) > far) continue;
      if (Math.abs(a1.y - b1.y) > far) continue;
      if (Math.abs(a1.z - b1.z) > far) continue;
      // Rope just behind is the same stretch, and the partner strand touches all along.
      const apart = Math.abs((a.travelled[i] as number) - (b.travelled[k] as number));
      if (stretch > 0 && apart <= stretch) continue;
      const { distance, point } = nearest(a1, a2, b1, b.points[k + 1] as Vec3);
      const depth = (touching - distance) / Math.min(a.thickness, b.thickness);
      if (depth > VISIBLE) hits.push({ between: [a.name, b.name], depth, point });
    }
  }
}

function findWrongOrder(
  network: Network,
  lines: readonly RopeLine[],
  part: ShapePart,
): WrongOrder[] {
  return lines.flatMap((line) => {
    const { along } = line;
    if (!along) return [];
    const spec = network.ropes.get(line.rope) as RopeSpec;
    // Where a knot is in the way, the rope goes over on purpose.
    const crossings = laidCrossings(line, network, part);
    return crossingPieces(line, lines, part, spec).flatMap((hit) => {
      const { other, index, mine, piece, theirs } = hit;
      const point = pointOn(line, index, mine);
      const height = part.distance(point) - part.distance(pointOn(other, piece, theirs));
      const before = other === line ? mix(along, piece, theirs) : undefined;
      const under = isUnder(crossings, other.rope, mix(along, index, mine), before);
      if (under ? height < 0 : height > 0) return [];
      return [{ rope: line.rope, other: other.rope, under, point, at: part.toSurface(point) }];
    });
  });
}

function asStrand(
  name: string,
  points: readonly Vec3[],
  thickness: number,
  kind: Strand['kind'],
  stretch = 0,
): Strand {
  const travelled = [0];
  for (let i = 1; i < points.length; i++) {
    const piece = length(subtract(points[i] as Vec3, points[i - 1] as Vec3));
    travelled.push((travelled[i - 1] as number) + piece);
  }
  return { name, points, thickness, travelled, kind, stretch };
}

/** The visible part of each knot, where it is drawn. The rest is inside the object. */
export function knotStrands(network: Network, part: ShapePart): Strand[] {
  return [...network.nodes.values()].flatMap((node) => {
    if (node.kind !== 'knot') return [];
    const { thickness, half, centre } = knotSize(node, network, part);
    const out = part.normal(centre);
    const side = cross({ x: 0, y: 1, z: 0 }, out);
    const turns: Vec3[][] = [];
    let isVisible = false;
    for (const { x, y, z } of wrapKnot({ width: 2 * half, thickness })) {
      const wasVisible = isVisible;
      isVisible = z >= 0;
      if (!isVisible) continue;
      if (!wasVisible) turns.push([]);
      const height = z + thickness / 2;
      turns.at(-1)?.push({
        x: centre.x + side.x * x + out.x * height,
        y: centre.y + y,
        z: centre.z + side.z * x + out.z * height,
      });
    }
    return turns.map((points) => asStrand(node.id, points, thickness, 'knot'));
  });
}

/** The smallest distance between two short pieces, and the place halfway between them there. */
function nearest(a1: Vec3, a2: Vec3, b1: Vec3, b2: Vec3): { distance: number; point: Vec3 } {
  const a = subtract(a2, a1);
  const b = subtract(b2, b1);
  const gap = subtract(a1, b1);
  const aa = dot(a, a) || 1e-12;
  const bb = dot(b, b) || 1e-12;
  const ab = dot(a, b);
  const ag = dot(a, gap);
  const bg = dot(b, gap);
  const area = aa * bb - ab * ab;
  let s = area > 1e-12 ? clamp((ab * bg - ag * bb) / area) : 0;
  const free = (ab * s + bg) / bb;
  const t = clamp(free);
  if (t !== free) s = clamp((ab * t - ag) / aa);
  const p = { x: a1.x + a.x * s, y: a1.y + a.y * s, z: a1.z + a.z * s };
  const q = { x: b1.x + b.x * t, y: b1.y + b.y * t, z: b1.z + b.z * t };
  const point = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2 };
  return { distance: length(subtract(p, q)), point };
}

function pointOn({ points }: RopeLine, index: number, t: number): Vec3 {
  const read = (axis: number) => {
    const from = points[index * 3 + axis] as number;
    return from + ((points[index * 3 + 3 + axis] as number) - from) * t;
  };
  return { x: read(0), y: read(1), z: read(2) };
}

function clamp(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
