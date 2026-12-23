import type { Vec3 } from '../model/geometry.ts';
import type { Network } from '../model/network.ts';
import { type Pull, type RopeSpec, ropeWidth } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { cross, length, subtract } from '../shapes/vector.ts';
import { pathLength, type RopeLine, type SectionLine } from './layRopes.ts';

export interface SettleResult {
  readonly lines: RopeLine[];
  /** False when the ropes were still moving after the last allowed round. */
  readonly settled: boolean;
  readonly rounds: number;
  /** Pulls that ran out of rope before reaching their target, by index. */
  readonly taut: readonly number[];
}

export interface SettleOptions {
  readonly maxRounds?: number;
}

/** Ropes count as settled when no point moves further than this in a round, in centimetres. */
const STILL = 1e-6;
/** How strongly a held point follows its target in each round. */
const FOLLOW = 0.3;
/** Furthest a held point follows in one round, in centimetres, so it goes around the object. */
const FOLLOW_LIMIT = 0.5;
/** Above 1 points overshoot a little, which straightens long sections in far fewer rounds. */
const OVERSHOOT = 1.7;
/** Ropes push each other this often in a round, as each push can bring them closer elsewhere. */
const PUSHES = 5;
/** Ropes count as side by side when they are no more than this too close, in centimetres. */
const CLOSE_ENOUGH = 1e-3;
/**
 * Ropes pushing each other can swing back and forth for ever. From this round on they take
 * smaller and smaller steps, until they rest.
 */
const CALM_FROM = 50;
/**
 * Their points keep trembling invisibly at sharp corners. They count as settled when no point has
 * moved further than `TREMBLE` from where it was `CALM_ROUNDS` earlier, in centimetres.
 */
const CALM_ROUNDS = 50;
const TREMBLE = 0.005;

interface Held {
  readonly points: Float64Array;
  readonly section: SectionLine;
  readonly index: number;
  readonly lift: number;
  readonly target: Vec3;
}

/** Two neighbouring ropes between the same nodes. The left one must stay on the left. */
interface Neighbours {
  readonly left: ActiveSection;
  readonly right: ActiveSection;
  readonly gap: number;
}

interface ActiveSection {
  readonly points: Float64Array;
  readonly section: SectionLine;
  readonly lift: number;
  readonly pulled: boolean;
  readonly heldIndex: number;
}

/**
 * Lets the ropes find a snug path while some sections are pulled.
 *
 * Nodes stay where they are. Only pulled sections move, so a pulled rope stops at its neighbour
 * instead of pushing it aside. The given lines are left unchanged.
 */
export function settle(
  network: Network,
  part: ShapePart,
  lines: readonly RopeLine[],
  pulls: readonly Pull[],
  options: SettleOptions = {},
): SettleResult {
  const maxRounds = options.maxRounds ?? 2000;
  const result = lines.map((line) => ({ ...line, points: line.points.slice() }));
  const held = pulls.map((pull) => findHeld(result, network, part, pull));
  const sections = result.flatMap((line) => {
    const lift = (network.ropes.get(line.rope) as RopeSpec).thickness / 2;
    return line.sections.map((section) => {
      const own = held.find((h) => h.section === section);
      return {
        points: line.points,
        section,
        lift,
        pulled: own !== undefined,
        heldIndex: own?.index ?? -1,
      };
    });
  });
  const active = sections.filter((section) => section.pulled);
  const neighbours = findNeighbours(network, result, sections);

  let rounds = 0;
  let moved = active.length === 0 ? 0 : Number.POSITIVE_INFINITY;
  const before = result.map((line) => line.points.slice());
  const earlier = result.map((line) => line.points.slice());
  let touching = false;
  let calm = false;
  while (moved > STILL && !calm && rounds < maxRounds) {
    rounds++;
    before.forEach((copy, i) => {
      copy.set((result[i] as RopeLine).points);
    });
    // Held points find their place first; the rest of the rope then straightens towards them.
    for (const h of held) follow(h, part);
    for (const h of held) keepLength(h, part);
    for (const section of active) straighten(section, part);
    for (const pair of neighbours) keepSides(pair, part);
    for (let push = 0; push < PUSHES; push++) {
      const overlaps = neighbours.map((pair) => keepOrder(pair, part));
      const largest = Math.max(0, ...overlaps);
      if (largest > 0) touching = true;
      if (largest <= CLOSE_ENOUGH) break;
    }
    if (touching && rounds > CALM_FROM) shortenStep(before, result, CALM_FROM / rounds);
    // Last, so that a rope never ends up inside the object.
    for (const section of active) keepOutside(section, part);
    moved = largestMove(before, result);
    if (touching && rounds % CALM_ROUNDS === 0) {
      calm = largestMove(earlier, result) < TREMBLE;
      earlier.forEach((copy, i) => {
        copy.set((result[i] as RopeLine).points);
      });
    }
  }

  return {
    lines: result,
    settled: moved <= STILL || calm,
    rounds,
    taut: held.flatMap((h, i) => (isTaut(h) ? [i] : [])),
  };
}

function findHeld(lines: readonly RopeLine[], network: Network, part: ShapePart, pull: Pull): Held {
  const line = lines.find((l) => l.rope === pull.rope);
  const [from, to] = pull.between;
  const section = line?.sections.find((s) => s.from === from && s.to === to);
  if (!line || !section) {
    throw new Error(`Rope "${pull.rope}" has no section between "${from}" and "${to}"`);
  }
  const count = section.last - section.first;
  if (count < 2) throw new Error('This section is too short to pull');
  const step = Math.min(Math.max(Math.round(pull.at * count), 1), count - 1);
  const lift = (network.ropes.get(pull.rope) as RopeSpec).thickness / 2;
  const surface = part.toPoint(pull.to);
  const normal = part.normal(surface);
  return {
    points: line.points,
    section,
    index: section.first + step,
    lift,
    target: {
      x: surface.x + normal.x * lift,
      y: surface.y + normal.y * lift,
      z: surface.z + normal.z * lift,
    },
  };
}

function findNeighbours(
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

function read(points: Float64Array, index: number): Vec3 {
  const i = index * 3;
  return { x: points[i] as number, y: points[i + 1] as number, z: points[i + 2] as number };
}

function move(points: Float64Array, index: number, by: Vec3, amount: number): void {
  const i = index * 3;
  points[i] = (points[i] as number) + by.x * amount;
  points[i + 1] = (points[i + 1] as number) + by.y * amount;
  points[i + 2] = (points[i + 2] as number) + by.z * amount;
}

function follow({ points, index, lift, target }: Held, part: ShapePart): void {
  const { x, y, z } = read(points, index);
  const towards = { x: target.x - x, y: target.y - y, z: target.z - z };
  const size = length(towards);
  move(points, index, towards, size * FOLLOW > FOLLOW_LIMIT ? FOLLOW_LIMIT / size : FOLLOW);
  pushOut(points, index, lift, part);
}

/** Moves each free point towards the middle of its neighbours, which shortens the path. */
function straighten({ points, section, lift, heldIndex }: ActiveSection, part: ShapePart): void {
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
    move(points, i, toMiddle, OVERSHOOT);
    pushOut(points, i, lift, part);
  }
}

/** Rope rests on the surface but is never pulled onto it, so it can span hollows. */
function pushOut(points: Float64Array, index: number, lift: number, part: ShapePart): void {
  const point = read(points, index);
  const depth = lift - part.distance(point);
  if (depth > 0) move(points, index, part.normal(point), depth);
}

function keepOutside({ points, section, lift }: ActiveSection, part: ShapePart): void {
  for (let i = section.first + 1; i < section.last; i++) pushOut(points, i, lift, part);
}

/**
 * Keeps neighbouring ropes in their stored left-to-right order, with room for both.
 *
 * The room is measured square to the rope. Measured straight sideways, ropes would overlap where
 * they run at an angle. Returns how much room was missing, in centimetres.
 */
function keepOrder({ left, right, gap }: Neighbours, part: ShapePart): number {
  return Math.max(keepBeside(left, right, -1, gap, part), keepBeside(right, left, 1, gap, part));
}

/**
 * Keeps matching points of two ropes in order, sideways across the line between the knots.
 *
 * Which side of a bent rope a point is on is only clear close to it. This rougher rule holds
 * everywhere, so ropes that push hard against each other never swap sides.
 */
function keepSides({ left, right, gap }: Neighbours, part: ShapePart): void {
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
    // Only pulled ropes give way. If both are pulled, they share the correction.
    const share = left.pulled && right.pulled ? 0.5 : 1;
    if (left.pulled) move(left.points, l, sideways, (-missing * share) / size);
    if (right.pulled) move(right.points, r, sideways, (missing * share) / size);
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
function isFree({ pulled, section }: ActiveSection, index: number): boolean {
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

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/** Rope available and used on each side of the held point. */
function sides({ points, section, index }: Held): { spare: number; towards: number }[] {
  const perPoint = section.length / (section.last - section.first);
  return [
    {
      spare: perPoint * (index - section.first) - pathLength(points, section.first, index),
      towards: index - 1,
    },
    {
      spare: perPoint * (section.last - index) - pathLength(points, index, section.last),
      towards: index + 1,
    },
  ];
}

/** Draws the held point back when a side would need more rope than it has. */
function keepLength(held: Held, part: ShapePart): void {
  const { points, index, lift } = held;
  for (let repeat = 0; repeat < 4; repeat++) {
    for (const side of [0, 1]) {
      const { spare, towards } = sides(held)[side] as { spare: number; towards: number };
      if (spare >= 0) continue;
      const p = read(points, index);
      const q = read(points, towards);
      const back = { x: q.x - p.x, y: q.y - p.y, z: q.z - p.z };
      const size = length(back);
      if (size > 0) move(points, index, back, Math.min(-spare, size / 2) / size);
      // Measure the next side from a point on the surface, not from inside the object.
      pushOut(points, index, lift, part);
    }
  }
}

function isTaut(held: Held): boolean {
  const p = read(held.points, held.index);
  const { x, y, z } = held.target;
  const missing = length({ x: x - p.x, y: y - p.y, z: z - p.z });
  return missing > 0.01 && sides(held).some(({ spare }) => spare < 0.01);
}

/** Goes only part of the way from where the ropes were at the start of a round. */
function shortenStep(
  before: readonly Float64Array[],
  after: readonly RopeLine[],
  part: number,
): void {
  before.forEach((old, line) => {
    const { points } = after[line] as RopeLine;
    old.forEach((from, i) => {
      points[i] = from + ((points[i] as number) - from) * part;
    });
  });
}

function largestMove(before: readonly Float64Array[], after: readonly RopeLine[]): number {
  let largest = 0;
  before.forEach((old, line) => {
    const { points } = after[line] as RopeLine;
    for (let i = 0; i < old.length; i++) {
      largest = Math.max(largest, Math.abs((points[i] as number) - (old[i] as number)));
    }
  });
  return largest;
}
