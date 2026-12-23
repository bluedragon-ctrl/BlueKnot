import type { Vec3 } from '../model/geometry.ts';
import type { Network } from '../model/network.ts';
import type { Crossing, RopeSpec } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { cross, length, subtract } from '../shapes/vector.ts';
import type { RopeLine } from './layRopes.ts';
import { meet, sameStretch, touchesKnot } from './stackRopes.ts';

/** While dragging, a crossing can shift this far between two moves, in places along the path. */
const SHIFT = 8;
/** An end this close behind a crossing, in centimetres, is still touching the rope it crossed. */
const JUST_CROSSED = 10.5;

export interface CrossingUpdate {
  /** Ropes lying flat, including the dragged one. */
  readonly lines: readonly RopeLine[];
  readonly network: Network;
  readonly part: ShapePart;
  readonly rope: string;
  readonly previous: readonly Crossing[];
  /** Number of places the path had then. */
  readonly previousCount: number;
  /** Number of places at the start of the path that did not change. */
  readonly unchanged: number;
  /** What the user wants now. */
  readonly under: boolean;
  /** Whether that is different from the last update. */
  readonly changed: boolean;
}

/**
 * Keeps track of what a dragged rope passes over and under.
 *
 * A crossing gets the user's choice when it appears, and keeps it. While the end only touches
 * another rope without having crossed it, the choice can still change.
 */
export function updateCrossings(update: CrossingUpdate): {
  readonly crossings: readonly Crossing[];
  /** The user wants to go under, but a knot is in the way. */
  readonly blocked: boolean;
} {
  const { lines, network, part, rope, previous, previousCount, unchanged, under, changed } = update;
  const line = lines.find((l) => l.rope === rope);
  const spec = network.ropes.get(rope) as RopeSpec;
  if (!line?.along) throw new Error(`Rope "${rope}" has no loose end`);
  const kept = previous.filter((c) => c.at < unchanged);
  // The changed part runs to the end, now and before. Places can lie much closer together in one
  // of them, as they do after tightening.
  const count = line.along.at(-1) as number;
  const scale = previousCount > unchanged ? (count - unchanged) / (previousCount - unchanged) : 1;
  const old = previous
    .filter((c) => c.at >= unchanged)
    .map((c) => ({ ...c, at: unchanged + (c.at - unchanged) * scale }));

  const found = findCrossings(line, lines, part, spec, unchanged);
  // The closest pairs belong together. What is left over is new.
  const pairs = found
    .flatMap((now) => old.map((before) => ({ now, before, away: shift(now, before) })))
    .filter(({ away }) => away < SHIFT)
    .sort((a, b) => a.away - b.away);
  const choice = new Map<Place, boolean>();
  const used = new Set<Crossing>();
  for (const { now, before } of pairs) {
    if (choice.has(now) || used.has(before)) continue;
    choice.set(now, before.under);
    used.add(before);
  }
  const active: Crossing[] = found.map((now) => ({ ...now, under: choice.get(now) ?? under }));

  const crossedFrom = placeBeforeEnd(line, JUST_CROSSED);
  for (const touch of findTouches(line, lines, part, network)) {
    const crossed = [...kept, ...active].some(
      (c) => c.at > crossedFrom && shift(c, { ...touch, at: c.at }) < SHIFT,
    );
    if (crossed) continue;
    const before = old.find((c) => shift(c, touch) < SHIFT && !used.has(c));
    active.push({ ...touch, under: changed || !before ? under : before.under });
  }

  const blocked = active.some(
    (c) => c.under && c.rope !== rope && touchesKnot(network, part, spec, pointAt(line, c.at)),
  );
  return { crossings: [...kept, ...active], blocked };
}

/** The place along the path this far before its end, in centimetres. */
function placeBeforeEnd(line: RopeLine, distance: number): number {
  const along = line.along as Float64Array;
  let i = along.length - 1;
  for (let left = distance; i > 0 && left > 0; i--) {
    left -= length(subtract(read(line, i), read(line, i - 1)));
  }
  return along[i] as number;
}

type Place = Omit<Crossing, 'under'>;

function shift(a: Place | Crossing, b: Place | Crossing): number {
  if (a.rope !== b.rope) return Number.POSITIVE_INFINITY;
  return Math.max(Math.abs(a.at - b.at), Math.abs((a.with ?? 0) - (b.with ?? 0)));
}

/** Ropes that existed before this one, plus the earlier part of the rope itself. */
function others(line: RopeLine, lines: readonly RopeLine[]): readonly RopeLine[] {
  return lines.slice(0, lines.indexOf(line) + 1);
}

function findCrossings(
  line: RopeLine,
  lines: readonly RopeLine[],
  part: ShapePart,
  { thickness }: RopeSpec,
  unchanged: number,
): Place[] {
  const along = line.along as Float64Array;
  return crossingPieces(line, lines, part, thickness, unchanged).flatMap((hit) => {
    const at = mix(along, hit.index, hit.mine);
    if (at < unchanged) return [];
    const place = { rope: hit.other.rope, at };
    return [hit.other === line ? { ...place, with: mix(along, hit.piece, hit.theirs) } : place];
  });
}

/** Two pieces of rope that cross when looking down on the surface. */
export interface CrossingPieces {
  readonly other: RopeLine;
  /** The loose rope's piece starts at this point, and the crossing is `mine` of the way along. */
  readonly index: number;
  readonly mine: number;
  /** The same for the other rope. */
  readonly piece: number;
  readonly theirs: number;
}

/** Everywhere a loose rope crosses itself or ropes before it, after a place along its path. */
export function crossingPieces(
  line: RopeLine,
  lines: readonly RopeLine[],
  part: ShapePart,
  thickness: number,
  after = 0,
): CrossingPieces[] {
  const along = line.along as Float64Array;
  const found: CrossingPieces[] = [];
  const behind = lastEarlier(line, thickness);
  for (let i = 0; i < along.length - 1; i++) {
    if ((along[i + 1] as number) <= after) continue;
    const from = read(line, i);
    const step = subtract(read(line, i + 1), from);
    const normal = part.normal(from);
    for (const other of others(line, lines)) {
      const count = other === line ? behind(i) : other.points.length / 3 - 1;
      for (let k = 0; k < count; k++) {
        const a = subtract(read(other, k), from);
        if (Math.abs(a.x) > 4 || Math.abs(a.y) > 4 || Math.abs(a.z) > 4) continue;
        const b = subtract(read(other, k + 1), from);
        const hit = intersect(step, a, subtract(b, a), normal);
        if (hit) found.push({ other, index: i, mine: hit.mine, piece: k, theirs: hit.theirs });
      }
    }
  }
  return found;
}

/** Ropes that the loose end is touching. */
function findTouches(
  line: RopeLine,
  lines: readonly RopeLine[],
  part: ShapePart,
  network: Network,
): Place[] {
  const along = line.along as Float64Array;
  const last = along.length - 1;
  const spec = network.ropes.get(line.rope) as RopeSpec;
  const point = read(line, last);
  const behind = lastEarlier(line, spec.thickness);
  return others(line, lines).flatMap((other) => {
    const { strands, thickness } = network.ropes.get(other.rope) as RopeSpec;
    const count = other === line ? behind(last) + 1 : other.points.length / 3;
    const pieces: number[] = [];
    const band = { points: other.points, strands, thickness };
    meet(point, part.normal(point), spec, band, count, ({ piece }) => pieces.push(piece));
    const place = { rope: other.rope, at: along[last] as number };
    if (other !== line) return pieces.length > 0 ? [place] : [];
    // Neighbouring turns can both be touched. Pieces next to each other are the same turn.
    return pieces
      .filter((piece, i) => i === 0 || piece - (pieces[i - 1] as number) > 1)
      .map((piece) => ({ ...place, with: along[piece] as number }));
  });
}

/** For a point on a rope, how many pieces before it belong to earlier turns. */
function lastEarlier(line: RopeLine, thickness: number): (index: number) => number {
  const travelled = [0];
  for (let i = 1; i < line.points.length / 3; i++) {
    travelled.push(
      (travelled[i - 1] as number) + length(subtract(read(line, i), read(line, i - 1))),
    );
  }
  const stretch = sameStretch(thickness);
  let earlier = 0;
  // Asked for in increasing order.
  return (index) => {
    while ((travelled[index] as number) - (travelled[earlier + 1] as number) > stretch) earlier++;
    return earlier;
  };
}

/** Where two short pieces cross when looking down on the surface. The first starts at zero. */
function intersect(
  step: Vec3,
  start: Vec3,
  along: Vec3,
  normal: Vec3,
): { mine: number; theirs: number } | null {
  const area = dot(cross(step, along), normal);
  if (area === 0) return null;
  const mine = dot(cross(start, along), normal) / area;
  const theirs = dot(cross(start, step), normal) / area;
  // Half open, so a crossing exactly at a shared point is counted once.
  return mine >= 0 && mine < 1 && theirs >= 0 && theirs < 1 ? { mine, theirs } : null;
}

function pointAt(line: RopeLine, at: number): Vec3 {
  const index = (line.along as Float64Array).findIndex((place) => place >= at);
  return read(line, index < 0 ? line.points.length / 3 - 1 : index);
}

export function mix(values: Float64Array, index: number, t: number): number {
  const from = values[index] as number;
  return from + ((values[index + 1] as number) - from) * t;
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function read({ points }: RopeLine, index: number): Vec3 {
  const i = index * 3;
  return { x: points[i] as number, y: points[i + 1] as number, z: points[i + 2] as number };
}
