import type { Vec3 } from '../model/geometry.ts';
import type { Network } from '../model/network.ts';
import { type RopeSpec, ropeWidth } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { cross, length, subtract } from '../shapes/vector.ts';
import { keepRound } from './bend.ts';
import type { RopeLine, SectionLine } from './layRopes.ts';

/** Above 1 points overshoot a little, which straightens long sections in far fewer rounds. */
const OVERSHOOT = 1.7;

/** Two neighbouring ropes between the same nodes. The left one must stay on the left. */
export interface Neighbours {
  readonly left: ActiveSection;
  readonly right: ActiveSection;
  readonly gap: number;
}

export interface ActiveSection {
  readonly points: Float64Array;
  readonly section: SectionLine;
  readonly lift: number;
  /** The rope does not bend more sharply than this. */
  readonly radius: number;
  /** Whether it can move. Its ends are tied and never do. */
  readonly pulled: boolean;
  /** The point held by a pull, or -1. */
  readonly heldIndex: number;
  /** The held point stays exactly where it is. Otherwise other ropes can push it. */
  readonly pinned?: boolean;
}

export function findNeighbours(
  network: Network,
  lines: readonly RopeLine[],
  sections: readonly ActiveSection[],
): Neighbours[] {
  const ropeOf = new Map(lines.map((line) => [line.points, line.rope]));
  const pairs: Neighbours[] = [];
  for (const left of sections) {
    const node = network.nodes.get(left.section.from);
    const leftRope = ropeOf.get(left.points) as string;
    const rightRope = node?.ropes[node.ropes.indexOf(leftRope) + 1];
    const right = sections.find(
      (s) =>
        ropeOf.get(s.points) === rightRope &&
        s.section.from === left.section.from &&
        s.section.to === left.section.to,
    );
    if (!right || (!left.pulled && !right.pulled)) continue;
    const widths = [leftRope, rightRope].map((id) =>
      ropeWidth(network.ropes.get(id as string) as RopeSpec),
    ) as [number, number];
    pairs.push({ left, right, gap: (widths[0] + widths[1]) / 2 });
  }
  return pairs;
}

export function read(points: Float64Array, index: number): Vec3 {
  const i = index * 3;
  return { x: points[i] as number, y: points[i + 1] as number, z: points[i + 2] as number };
}

export function move(points: Float64Array, index: number, by: Vec3, amount: number): void {
  const i = index * 3;
  points[i] = (points[i] as number) + by.x * amount;
  points[i + 1] = (points[i + 1] as number) + by.y * amount;
  points[i + 2] = (points[i + 2] as number) + by.z * amount;
}

/**
 * Moves each free point towards the middle of its neighbours, which shortens the path.
 * No point moves further than `limit`.
 */
export function straighten(
  { points, section, lift, heldIndex }: ActiveSection,
  part: ShapePart,
  limit = Number.POSITIVE_INFINITY,
): void {
  for (let i = section.first + 1; i < section.last; i++) {
    if (i === heldIndex) continue;
    const a = read(points, i - 1);
    const p = read(points, i);
    const b = read(points, i + 1);
    const toMiddle = {
      x: (a.x + b.x) / 2 - p.x,
      y: (a.y + b.y) / 2 - p.y,
      z: (a.z + b.z) / 2 - p.z,
    };
    const size = length(toMiddle);
    move(points, i, toMiddle, size * OVERSHOOT > limit ? limit / size : OVERSHOOT);
    pushOut(points, i, lift, part);
  }
}

/** Rounds sharp bends. A held point stays, so the rope beside it makes way. */
export function roundBends(own: ActiveSection, limit: number, backwards: boolean): void {
  const { points, section, radius, heldIndex } = own;
  const canMove = (i: number) => i !== heldIndex && isFree(own, i);
  keepRound(points, section.first, section.last, radius, canMove, limit, backwards);
}

/** Rope rests on the surface but is never pulled onto it, so it can span hollows. */
export function pushOut(points: Float64Array, index: number, lift: number, part: ShapePart): void {
  const point = read(points, index);
  const depth = lift - part.distance(point);
  if (depth > 0) move(points, index, part.normal(point), depth);
}

export function keepOutside({ points, section, lift }: ActiveSection, part: ShapePart): void {
  for (let i = section.first + 1; i < section.last; i++) pushOut(points, i, lift, part);
}

/**
 * Keeps neighbouring ropes in their stored left-to-right order, with room for both.
 *
 * The room is measured square to the rope. Measured straight sideways, ropes would overlap where
 * they run at an angle. Returns how much room was missing, in centimetres.
 */
export function keepOrder({ left, right, gap }: Neighbours, part: ShapePart): number {
  return Math.max(keepBeside(left, right, -1, gap, part), keepBeside(right, left, 1, gap, part));
}

/**
 * Keeps matching points of two ropes in order, sideways across the line between the knots.
 *
 * Which side of a bent rope a point is on is only clear close to it. This rougher rule holds
 * everywhere, so ropes that push hard against each other never swap sides.
 */
export function keepSides({ left, right, gap }: Neighbours, part: ShapePart): void {
  const count = Math.min(
    left.section.last - left.section.first,
    right.section.last - right.section.first,
  );
  const start = read(left.points, left.section.first);
  const along = subtract(read(left.points, left.section.last), start);
  for (let i = 1; i < count; i++) {
    const l = left.section.first + i;
    const r = right.section.first + i;
    const a = read(left.points, l);
    const sideways = cross(part.normal(a), along);
    const size = length(sideways);
    const apart = subtract(read(right.points, r), a);
    const missing =
      gap - (apart.x * sideways.x + apart.y * sideways.y + apart.z * sideways.z) / size;
    if (missing <= 0) continue;
    // Only free ropes give way. If both are free, they share the correction.
    const [freeLeft, freeRight] = [isFree(left, l), isFree(right, r)];
    const share = freeLeft && freeRight ? 0.5 : 1;
    if (freeLeft) move(left.points, l, sideways, (-missing * share) / size);
    if (freeRight) move(right.points, r, sideways, (missing * share) / size);
  }
}

/** Keeps every point of a rope on its own side of the other rope: 1 is right, -1 is left. */
function keepBeside(
  own: ActiveSection,
  other: ActiveSection,
  side: 1 | -1,
  gap: number,
  part: ShapePart,
): number {
  let largest = 0;
  for (let i = own.section.first; i <= own.section.last; i++) {
    const { piece, t, across, away } = placeBeside(read(own.points, i), other, part);
    const missing = gap - away * side;
    if (missing <= 0) continue;
    // Whatever can move shares the correction. Tied ends push the other rope away, but stay.
    const mine = isFree(own, i) ? 1 : 0;
    const first = isFree(other, piece) ? 1 - t : 0;
    const second = isFree(other, piece + 1) ? t : 0;
    const total = mine + first * first + second * second;
    if (total === 0) continue;
    largest = Math.max(largest, missing);
    // The limit keeps a point that can hardly help from being thrown far away.
    const push = (missing * side) / Math.max(total, 0.25);
    if (mine) move(own.points, i, across, push);
    if (first) move(other.points, piece, across, -push * first);
    if (second) move(other.points, piece + 1, across, -push * second);
  }
  return largest;
}

/** Only pulled ropes give way, and only between their ends, which are tied. */
export function isFree(
  { pulled, section, pinned, heldIndex }: ActiveSection,
  index: number,
): boolean {
  if (pinned && index === heldIndex) return false;
  return pulled && index > section.first && index < section.last;
}

/** Where a rope passes closest to a point, looking down on the surface. */
interface Beside {
  /** The place lies between point `piece` and the next, `t` of the way. */
  readonly piece: number;
  readonly t: number;
  /** Unit direction along the surface from the rope towards its right. */
  readonly across: Vec3;
  /** Distance from the rope, negative on its left. */
  readonly away: number;
}

function placeBeside(point: Vec3, { points, section }: ActiveSection, part: ShapePart): Beside {
  const normal = part.normal(point);
  let nearest = Number.POSITIVE_INFINITY;
  let piece = section.first;
  let t = 0;
  let from: Vec3 = { x: 0, y: 0, z: 0 };
  // Written out in numbers, as this runs for every point of both ropes many times per round.
  for (let k = section.first; k < section.last; k++) {
    const i = k * 3;
    const ax = points[i] as number;
    const ay = points[i + 1] as number;
    const az = points[i + 2] as number;
    const bx = (points[i + 3] as number) - ax;
    const by = (points[i + 4] as number) - ay;
    const bz = (points[i + 5] as number) - az;
    const px = point.x - ax;
    const py = point.y - ay;
    const pz = point.z - az;
    const size = bx * bx + by * by + bz * bz;
    const at = size > 0 ? Math.min(Math.max((px * bx + py * by + pz * bz) / size, 0), 1) : 0;
    const x = px - bx * at;
    const y = py - by * at;
    const z = pz - bz * at;
    const up = x * normal.x + y * normal.y + z * normal.z;
    // Without the part that points away from the surface.
    const distance = x * x + y * y + z * z - up * up;
    if (distance >= nearest) continue;
    nearest = distance;
    piece = k;
    t = at;
    from = { x: x - normal.x * up, y: y - normal.y * up, z: z - normal.z * up };
  }
  nearest = length(from);

  // At a corner, the pieces on both sides decide together which side the point is on.
  const before = t === 0 ? Math.max(piece - 1, section.first) : piece;
  const after = t === 1 ? Math.min(piece + 2, section.last) : piece + 1;
  const right = cross(normal, subtract(read(points, after), read(points, before)));
  const away = dot(from, right) < 0 ? -nearest : nearest;
  // Away from the nearest place. On the rope itself there is no such direction.
  const direction = nearest > 1e-6 ? from : right;
  const size = nearest > 1e-6 ? away : length(right);
  return {
    piece,
    t,
    across: { x: direction.x / size, y: direction.y / size, z: direction.z / size },
    away,
  };
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
