import type { Vec3 } from '../model/geometry.ts';
import type { Network } from '../model/network.ts';
import type { Pull, RopeSpec } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { length } from '../shapes/vector.ts';
import { bendRadius } from './bend.ts';
import { pathLength, type RopeLine, type SectionLine } from './layRopes.ts';
import {
  findNeighbours,
  keepOrder,
  keepOutside,
  keepSides,
  move,
  pushOut,
  read,
  roundBends,
  straighten,
} from './sections.ts';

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
/** Ropes push each other this often in a round, as each push can bring them closer elsewhere. */
const PUSHES = 5;
/** Sharp bends are opened this often in a round, from both ends in turn. */
const BENDS = 4;
/** Furthest a point moves at once to open a bend, in centimetres. */
const MAX_BEND = 0.3;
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
    const rope = network.ropes.get(line.rope) as RopeSpec;
    const lift = rope.thickness / 2;
    const radius = bendRadius(rope);
    return line.sections.map((section) => {
      const own = held.find((h) => h.section === section);
      return {
        points: line.points,
        section,
        lift,
        radius,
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
    for (const section of active) {
      straighten(section, part);
      for (let n = 0; n < BENDS; n++) roundBends(section, MAX_BEND, n % 2 === 1);
    }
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

function follow({ points, index, lift, target }: Held, part: ShapePart): void {
  const { x, y, z } = read(points, index);
  const towards = { x: target.x - x, y: target.y - y, z: target.z - z };
  const size = length(towards);
  move(points, index, towards, size * FOLLOW > FOLLOW_LIMIT ? FOLLOW_LIMIT / size : FOLLOW);
  pushOut(points, index, lift, part);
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
