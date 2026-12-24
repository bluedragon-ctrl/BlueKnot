/**
 * Turns the ropes of a network into strands in space for `ropes3d.ts`, and back.
 *
 * On the way there, what is over and under comes from the user's choices, through `stackRopes`. On
 * the way back it comes from where the strands are.
 */
import type { Vec3 } from '../model/geometry.ts';
import type { InSpace, Network, Opening, Pin, Section } from '../model/network.ts';
import { type Crossing, type RopeSpec, ropeWidth } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { knotStrands } from './inspect.ts';
import { layRopes, type RopeLine, type SectionLine } from './layRopes.ts';
import { findThreaded, mapPoints, sideOf } from './loops.ts';
import { withOpenings } from './openings.ts';
import { curve, DEFAULTS, lengthOf, resample, type StrandInput, spread } from './ropes3d.ts';
import type { Route } from './route.ts';
import { stackRopes } from './stackRopes.ts';
import { strandLines } from './strands.ts';

/**
 * Newly laid rope is this thin at first, in centimetres, as strands would often start inside each
 * other otherwise. The solver then lets it grow, while blue rope lying on it rises.
 */
const THIN = 0.2;
/**
 * Distance between the points of newly laid rope, in centimetres. It is no more than the thinnest
 * rope has once grown. Closer points make growing slower.
 */
const LAID_SPACING = DEFAULTS.spacing * 2 * THIN;
/** Other browsers may place points differently by less than this, in centimetres. */
const ROUNDING = 1e-9;
/** A crossing this close to the end of the rope, in places, is the one that the end touched. */
const AT_END = 8;
/** Another rope closer than this, in thicknesses from centre to centre, is touched. */
const TOUCHING = 1.4;
/** Rope this many times further away than touching could still seem to lie on it. */
const BESIDE = 4;
/** It was pushed away when it moved further than this, in centimetres. */
const MOVED = 0.01;

/** Strands to calculate with, and what is needed to turn them back into ropes. */
export interface Lifted {
  readonly strands: readonly StrandInput[];
  /** The strands of the loose rope come first, then the pieces of the others. */
  readonly loose: number;
  /** The pinned stretches, as numbers of points that stay. */
  readonly pins: readonly Pin[];
  /** The point that stays where the loose part begins. */
  readonly start: number;
  readonly pieces: readonly Piece[];
}

/** Part of a strand of another rope: a section, or one side of a place the user pulled. */
interface Piece {
  readonly rope: string;
  readonly section: SectionLine;
  readonly strand: number;
}

/** Where a strand is now, and which of its points stay. */
export interface StrandState {
  readonly points: Float64Array;
  readonly stays: Uint8Array;
}

/** What the loose rope looks like after calculating in 3D. */
export interface Lowered {
  readonly route: Route;
  readonly crossings: readonly Crossing[];
  readonly openings: readonly Opening[];
  readonly pins: readonly Pin[];
  readonly space: InSpace;
}

export interface LiftInput {
  /** With the loose rope as it lies now. */
  readonly network: Network;
  readonly part: ShapePart;
  readonly rope: string;
  /** The other ropes, before those on top are raised. */
  readonly others: readonly RopeLine[];
}

export interface LiftOptions {
  /** Rope keeps its shape as far as it can, instead of being pulled tight. */
  readonly keeps?: boolean;
}

/** A stretch of points that stay, by their numbers. */
interface Range {
  readonly from: number;
  readonly to: number;
}

export function liftRopes(
  { network, part, rope, others }: LiftInput,
  { keeps = false }: LiftOptions = {},
): Lifted {
  const spec = network.ropes.get(rope) as RopeSpec;
  const section = network.sections.find((s) => s.rope === rope && s.route) as Section;
  const others3D = others.filter((line) => line.rope !== rope);
  const stacked = (net: Network) => {
    const lines = layRopes(net, part).map(
      (line) => others3D.find((o) => o.rope === line.rope) ?? line,
    );
    return stackRopes(net, part, lines);
  };
  const full = stacked(network);
  const thinSpec = { ...spec, thickness: THIN };
  const thin = stacked({ ...network, ropes: new Map(network.ropes).set(rope, thinSpec) });
  const find = (lines: readonly RopeLine[], id: string) =>
    lines.find((line) => line.rope === id) as RopeLine;

  // Rope that was tight already goes on from where it is. Only new rope has to find room.
  // Strands that keep their shape may be inside each other, so they always have to find room.
  const isLaid = keeps || find(thin, rope).space?.known.at(-1) !== 1 || hasGaps(find(thin, rope));
  const own = isLaid ? find(thin, rope) : find(full, rope);
  const ownSpec = isLaid ? thinSpec : spec;
  const goal = find(full, rope);
  const along = own.along as Float64Array;
  const first = own.sections.at(-1)?.first ?? 0;
  const last = along.length - 1;
  const pinned = (section.pins ?? []).map((pin) => ({
    ...pin,
    from: indexOf(along, first, pin.from),
    to: indexOf(along, first, pin.to),
  }));
  const size = Math.max(ropeWidth(spec), 0.8);
  // Nothing pulls a loop out of its knot when rope keeps its shape.
  const held = keeps ? [] : heldLoops(own, part, size);
  const ranges = joined([{ from: 0, to: first }, ...pinned, ...held, { from: last, to: last }]);

  const strands: StrandInput[] = [];
  const lines = strandLines(own, ownSpec, part).map(flatten);
  const goals = strandLines(goal, spec, part).map(flatten);
  const goalAlong = goal.along as Float64Array;
  const goalFirst = goal.sections.at(-1)?.first ?? 0;
  /** Where a point that stays goes, by its number in the line that is thin. */
  const goalOf = (at: number) => {
    if (at < first) return (at / first) * goalFirst;
    const i = Math.min(Math.floor(at), last);
    const place =
      (along[i] as number) +
      ((along[Math.min(i + 1, last)] as number) - (along[i] as number)) * (at - i);
    return placeIn(goalAlong, goalFirst, place);
  };
  const apart = DEFAULTS.spacing * spec.thickness;
  /** Numbers in the line of all points that stay, for each range. */
  const staying = ranges.map(({ from, to }) => {
    if (!isLaid || from === to) return Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const pieces = Math.max(1, Math.round(lengthOf(own.points, from, to - from + 1) / apart));
    // Places where something begins or ends have to be among them.
    const marks = [from, to, first, ...pinned.flatMap((p) => [p.from, p.to])];
    const even = Array.from({ length: pieces + 1 }, (_, i) => from + ((to - from) * i) / pieces);
    const all = [...even, ...marks.filter((m) => m > from && m < to)];
    return [...new Set(all)].sort((a, b) => a - b);
  });
  const numbers = staying.flat();
  lines.forEach((line, k) => {
    const points: number[] = [];
    const target: number[] = [];
    const stays: number[] = [];
    staying.forEach((range, r) => {
      const before = staying[r - 1]?.at(-1);
      if (before !== undefined) {
        const free = line.slice(before * 3, ((range[0] as number) + 1) * 3);
        const between = isLaid
          ? spread(smoothKnown(free, own.space?.known.subarray(before)), LAID_SPACING)
          : free;
        for (let i = 3; i < between.length - 3; i++) {
          points.push(between[i] as number);
          target.push(between[i] as number);
          if (i % 3 === 0) stays.push(0);
        }
      }
      for (const at of range) {
        points.push(...pointIn(line, at));
        target.push(...pointIn(goals[k] as Float64Array, isLaid ? goalOf(at) : at));
        stays.push(1);
      }
    });
    strands.push({
      name: `${rope}${k}`,
      points: rounded(points),
      thickness: ownSpec.thickness,
      ...(lines.length === 2 && { partner: `${rope}${1 - k}` }),
      stays: Uint8Array.from(stays),
      ...(keeps && { keeps }),
      ...(isLaid && { growsTo: { points: rounded(target), thickness: spec.thickness } }),
    });
  });

  const pieces: Piece[] = [];
  const knots = knotStrands(network, part).map(({ name, points, thickness }, i) => ({
    name: `${name}.${i}`,
    points: rounded(flatten(points)),
    thickness,
    fixed: true,
  }));
  for (const { rope: id } of others3D) {
    const lying = find(thin, id);
    const other = network.ropes.get(id) as RopeSpec;
    const risen = strandLines(find(full, id), other, part).map(flatten);
    strandLines(lying, other, part).forEach((line, k) => {
      const parts = lying.sections.flatMap((s) => cutAtPull(network, id, s));
      const names = parts.map((_, i) => `${id}${k}.${i}`);
      // Knots are drawn tight around their ropes, and sections of a rope meet in them.
      const ignored = [...names, ...knots.map(({ name }) => name)];
      parts.forEach(({ section, from, to, length }, i) => {
        const cut = flatten(line.slice(from, to + 1));
        const isKnown = lying.space?.known.subarray(from, to + 1).every((n) => n === 1);
        const points = isKnown ? cut : spread(cut, DEFAULTS.spacing * other.thickness);
        const target = points.slice();
        target.set((risen[k] as Float64Array).subarray(from * 3, from * 3 + 3));
        target.set((risen[k] as Float64Array).subarray(to * 3, to * 3 + 3), target.length - 3);
        const name = names[i] as string;
        strands.push({
          name,
          points: rounded(points),
          thickness: other.thickness,
          stays: new Uint8Array(points.length / 3),
          limit: round(length),
          ...(keeps && { keeps }),
          ...(other.strands === 2 && { partner: `${id}${1 - k}.${i}` }),
          ignores: new Set(ignored.filter((n) => n !== name)),
          ...(isLaid && { growsTo: { points: rounded(target), thickness: other.thickness } }),
        });
        pieces.push({ rope: id, section, strand: k });
      });
    });
  }
  return {
    strands: [...strands, ...knots],
    loose: lines.length,
    pins: pinned.map((pin) => ({
      ...pin,
      from: numbers.indexOf(pin.from),
      to: numbers.indexOf(pin.to),
    })),
    start: numbers.indexOf(first),
    pieces,
  };
}

/**
 * The ropes of a network after calculating. `states` belong to the strands of `lifted`, in order.
 * Without `isFinal`, crossings are missing and all other ropes count as held, which is enough to
 * show the ropes.
 */
export function lowerRopes(
  { network, part, rope, others }: LiftInput,
  lifted: Lifted,
  states: readonly StrandState[],
  isFinal: boolean,
): Lowered {
  const { loose, start, pins } = lifted;
  const { strands, marks } = evenOut(states.slice(0, loose));
  const first = marks[start] as number;
  const centre = middle(strands);
  const count = centre.length / 3;
  const space = Array.from({ length: count - first }, (_, i) =>
    strands.map((points) => read(points, first + i)),
  );
  const old = network.sections.find((s) => s.rope === rope && s.route) as Section;
  const begin = network.nodes.get(old.from)?.at;
  const end = network.nodes.get(old.to)?.at;
  if (!begin || !end) throw new Error(`Rope "${rope}" has no loose end`);
  const path = Array.from({ length: count - first - 1 }, (_, i) =>
    i === count - first - 2 ? end : part.toSurface(read(centre, first + 1 + i)),
  );
  const openings = openingsOf(network, lifted, states, isFinal ? { strands, first } : undefined);
  const loosePart = centre.slice(first * 3);
  const lines = isFinal ? withOpenings(others, openings).filter((o) => o.rope !== rope) : [];
  const found = crossingsOf(part, rope, loosePart, lines);
  const touched = isFinal ? touchedByEnd(old, path.length, found) : [];
  return {
    route: { start: begin, path },
    crossings: [...found, ...touched],
    openings,
    pins: pins.map((pin) => ({
      ...pin,
      from: (marks[pin.from] as number) - first,
      to: (marks[pin.to] as number) - first,
    })),
    space,
  };
}

/** The places of a path that are still where they were, after it was changed in another way. */
export function stillInSpace(
  old: { readonly route: Route; readonly space?: InSpace | undefined },
  route: Route,
): InSpace {
  const { space = [] } = old;
  if (space.length === 0) return [];
  const key = (v: number) => Math.round(v * 1e5);
  const before = new Map<number, number[]>();
  old.route.path.forEach(({ v }, i) => {
    if (space[i + 1]) before.set(key(v), [...(before.get(key(v)) ?? []), i]);
  });
  let next = 0;
  const kept = route.path.map(({ u, v }) => {
    const found = [-1, 0, 1]
      .flatMap((by) => before.get(key(v) + by) ?? [])
      .filter((i) => {
        const place = old.route.path[i];
        if (!place || i < next) return false;
        const around = place.u - u - Math.round(place.u - u);
        return Math.abs(place.v - v) < 1e-7 && Math.abs(around) < 1e-7;
      });
    if (found.length === 0) return undefined;
    const i = Math.min(...found);
    next = i + 1;
    return space[i + 1];
  });
  // The start always stays. It only counts with the rope after it, as that gives its direction.
  return [kept[0] && space[0], ...kept];
}

/** Whether a rope in space was laid on or moved somewhere since. */
function hasGaps({ space, sections }: RopeLine): boolean {
  const first = sections.at(-1)?.first ?? 0;
  return !space || space.known.subarray(first).some((known) => known !== 1);
}

/**
 * Loops pulled through another loop of the rope, as points that stay. In real rope, friction holds
 * them. The knot can close around them, which makes a slipped knot.
 */
function heldLoops(line: RopeLine, part: ShapePart, width: number): Range[] {
  const { points } = line;
  // Points are not evenly spaced, so everything is compared in centimetres along the rope.
  const passed = [0];
  for (let i = 1; i < points.length / 3; i++) {
    passed.push((passed[i - 1] as number) + lengthOf(points, i - 1, 2));
  }
  const lengthAt = (at: number) => {
    const i = Math.min(Math.floor(at), passed.length - 2);
    const from = passed[i] as number;
    return from + ((passed[i + 1] as number) - from) * (at - i);
  };
  const own = meetings(points, points, part, true).map((meet) => ({
    ...meet,
    at: lengthAt(meet.at),
    with: lengthAt(meet.with),
  }));
  return findThreaded(own, 4 * width, width / 4).flatMap(({ from, to }) => {
    const by = Math.min(1.5 * width, (to - from) / 2);
    const first = passed.findIndex((length) => length >= from + by);
    const last = passed.findLastIndex((length) => length <= to - by);
    return first >= 0 && last >= first ? [{ from: first, to: last }] : [];
  });
}

interface Met {
  /** Between point `at` of the first line and the next. */
  readonly at: number;
  readonly with: number;
  readonly side: 1 | -1;
  readonly under: boolean;
  /** How far the first line is above the other, in centimetres. */
  readonly higher: number;
}

/** Where two lines cross, looking down on the surface. The one further out is on top. */
export function meetings(
  mine: Float64Array,
  theirs: Float64Array,
  part: ShapePart,
  own: boolean,
): Met[] {
  const [a, b] = [mapPoints(mine, part), mapPoints(theirs, part)];
  const height = (points: Float64Array, i: number, t: number) => {
    const from = part.distance(read(points, i));
    return from + (part.distance(read(points, i + 1)) - from) * t;
  };
  let longest = 0;
  for (let k = 0; k < b.length / 2 - 1; k++) {
    longest = Math.max(longest, Math.abs((b[k * 2 + 3] as number) - (b[k * 2 + 1] as number)));
  }
  const found: Met[] = [];
  for (let i = 0; i < a.length / 2 - 1; i++) {
    const low = Math.min(a[i * 2 + 1] as number, a[i * 2 + 3] as number) - longest;
    const high = Math.max(a[i * 2 + 1] as number, a[i * 2 + 3] as number) + longest;
    const count = own ? i - 1 : b.length / 2 - 1;
    for (let k = 0; k < count; k++) {
      const up = b[k * 2 + 1] as number;
      if (up < low || up > high) continue;
      // On the opposite side of the object, the shorter way round can change along a piece.
      const across = (b[k * 2] as number) - (a[i * 2] as number);
      if (Math.abs(across - Math.round(across)) > 0.25) continue;
      const from = sideOf(b, k, a, i);
      const to = sideOf(b, k, a, i + 1);
      if (from >= 0 === to >= 0) continue;
      const start = sideOf(a, i, b, k);
      const end = sideOf(a, i, b, k + 1);
      if (start >= 0 === end >= 0) continue;
      const s = from / (from - to);
      const t = start / (start - end);
      const higher = height(mine, i, s) - height(theirs, k, t);
      found.push({ at: i + s, with: k + t, side: to >= 0 ? 1 : -1, under: higher < 0, higher });
    }
  }
  return found;
}

function crossingsOf(
  part: ShapePart,
  rope: string,
  loose: Float64Array,
  lines: readonly RopeLine[],
): Crossing[] {
  const others = lines.flatMap(({ rope: other, points }) =>
    meetings(loose, points, part, false).map(({ at, under }) => ({ rope: other, at, under })),
  );
  const own = meetings(loose, loose, part, true).map(({ at, with: other, under }) => ({
    rope,
    at,
    with: other,
    under,
  }));
  return [...others, ...own].sort((a, b) => a.at - b.at);
}

/**
 * Ropes that the end touches without crossing them. It can still come to cross them when it is
 * dragged on, and goes over or under as the user chose. Where strands are does not tell that.
 */
function touchedByEnd(
  { route = [], crossings = [] }: Section,
  end: number,
  found: readonly Crossing[],
): Crossing[] {
  return crossings
    .filter((c) => c.with === undefined && c.at >= route.length + 1 - ROUNDING)
    .filter((c) => !found.some(({ rope, at }) => rope === c.rope && end - at < AT_END))
    .map((c) => ({ ...c, at: end }));
}

/** How the other ropes lie, for all sections that were touched or pushed away. */
function openingsOf(
  network: Network,
  { strands, loose, pieces }: Lifted,
  states: readonly StrandState[],
  tight: { readonly strands: readonly Float64Array[]; readonly first: number } | undefined,
): Opening[] {
  const groups = new Map<SectionLine, { rope: string; numbers: number[] }>();
  pieces.forEach(({ rope, section }, i) => {
    const group = groups.get(section) ?? { rope, numbers: [] };
    groups.set(section, group);
    group.numbers.push(i);
  });
  const count = tight ? (tight.strands[0] as Float64Array).length / 3 - tight.first : 0;
  const found = [...groups].map(([section, { rope, numbers }]) => {
    const between = [section.from, section.to] as const;
    const pull = network.pulls.find(
      (p) => p.rope === rope && p.between[0] === between[0] && p.between[1] === between[1],
    );
    const total = Math.max(...pieces.filter((p) => p.rope === rope).map((p) => p.strand)) + 1;
    // The pieces of one strand follow each other, and share the place where they were cut.
    const each = Array.from({ length: total }, (_, k) =>
      numbers.filter((i) => pieces[i]?.strand === k).map((i) => states[loose + i] as StrandState),
    );
    const joinedUp = each.map((own) => {
      const points = own.flatMap((s, i) => Array.from(i === 0 ? s.points : s.points.slice(3)));
      const stays = new Uint8Array(points.length / 3);
      let at = 0;
      for (const piece of own.slice(0, -1)) {
        at += piece.points.length / 3 - 1;
        stays[at] = 1;
      }
      return { points: Float64Array.from(points), stays };
    });
    const { strands: space } = evenOut(joinedUp);
    // Only a finished result needs this, and it takes long enough to be left out of the others.
    const moved =
      tight !== undefined &&
      numbers.some((i) => {
        const input = strands[loose + i] as StrandInput;
        return hasMoved(input, states[loose + i] as StrandState);
      });
    const { thickness } = strands[loose + (numbers[0] as number)] as StrandInput;
    const red = strands[0] as StrandInput;
    const touching = (TOUCHING * (thickness + (red.growsTo?.thickness ?? red.thickness))) / 2;
    const until = tight ? lastNear(tight, space, touching) : count;
    // Rope beside it was in its way too, so it may not be raised over it later.
    const near = tight && until === 0 ? lastNear(tight, space, touching * BESIDE) : 0;
    return { rope, between, points: middle(space), space, pull, until, near, moved };
  });
  const last = Math.max(0, ...found.map((o) => o.until));
  return found.flatMap(({ moved, near, ...opening }) => {
    if (!tight || opening.until > 0) return [opening];
    // Pushed away by another blue rope, so it goes back when that one does.
    if (moved) return [{ ...opening, until: last }];
    return near > 0 ? [{ ...opening, until: near }] : [];
  });
}

function hasMoved({ points }: StrandInput, now: StrandState): boolean {
  // Points slide along the strand, so the distance to the old line counts.
  const old = points as Float64Array;
  for (let i = 0; i < now.points.length / 3; i++) {
    const at = read(now.points, i);
    let least = Number.POSITIVE_INFINITY;
    for (let k = 0; k < old.length / 3 - 1; k++) least = Math.min(least, toPiece(at, old, k));
    if (least > MOVED) return true;
  }
  return false;
}

function toPiece(p: Vec3, line: Float64Array, k: number): number {
  const [a, b] = [read(line, k), read(line, k + 1)];
  const [x, y, z] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const size = x * x + y * y + z * z;
  const t = size > 0 ? ((p.x - a.x) * x + (p.y - a.y) * y + (p.z - a.z) * z) / size : 0;
  const by = Math.min(Math.max(t, 0), 1);
  return Math.hypot(p.x - a.x - x * by, p.y - a.y - y * by, p.z - a.z - z * by);
}

/** The last place of the loose rope that is this near to a section, or 0. */
function lastNear(
  { strands, first }: { readonly strands: readonly Float64Array[]; readonly first: number },
  section: readonly Float64Array[],
  near: number,
): number {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (const points of section) {
    for (let k = 1; k < points.length; k += 3) {
      low = Math.min(low, points[k] as number);
      high = Math.max(high, points[k] as number);
    }
  }
  const count = (strands[0] as Float64Array).length / 3;
  for (let i = count - 1; i > first; i--) {
    for (const strand of strands) {
      const p = read(strand, i);
      if (p.y < low - near || p.y > high + near) continue;
      for (const points of section) {
        for (let k = 0; k < points.length; k += 3) {
          const x = (points[k] as number) - p.x;
          const y = (points[k + 1] as number) - p.y;
          const z = (points[k + 2] as number) - p.z;
          if (x * x + y * y + z * z < near * near) return i - first;
        }
      }
    }
  }
  return 0;
}

/** A place the user pulled stays, so the rope on each side of it has its own length. */
function cutAtPull(network: Network, rope: string, section: SectionLine) {
  const { from, to, first, last, length } = section;
  const pull = network.pulls.find(
    (p) => p.rope === rope && p.between[0] === from && p.between[1] === to,
  );
  if (!pull) return [{ section, from: first, to: last, length }];
  const count = last - first;
  const at = first + Math.min(Math.max(Math.round(pull.at * count), 1), count - 1);
  return [
    { section, from: first, to: at, length: (length * (at - first)) / count },
    { section, from: at, to: last, length: (length * (last - at)) / count },
  ];
}

/**
 * Strands of one rope with as many points each, so that they can be numbered together. Points that
 * stay belong together. `marks` are the new numbers of these.
 */
function evenOut(states: readonly StrandState[]): { strands: Float64Array[]; marks: number[] } {
  const held = states.map(({ points, stays }) => {
    const count = points.length / 3;
    return Array.from({ length: count }, (_, i) => i).filter(
      (i) => i === 0 || i === count - 1 || stays[i],
    );
  });
  const all = held[0] as number[];
  const strands = states.map((): number[] => []);
  const marks = [0];
  strands.forEach((out, k) => {
    out.push(...(states[k] as StrandState).points.slice(0, 3));
  });
  for (let h = 1; h < all.length; h++) {
    const gap = (k: number) => ((held[k]?.[h] as number) - (held[k]?.[h - 1] as number)) as number;
    const pieces = Math.max(...states.map((_, k) => gap(k)));
    strands.forEach((out, k) => {
      const from = held[k]?.[h - 1] as number;
      const cut = (states[k] as StrandState).points.slice(from * 3, (from + gap(k) + 1) * 3);
      const even = gap(k) === pieces ? cut : resample(cut, pieces);
      for (let i = 3; i < even.length; i++) out.push(even[i] as number);
    });
    marks.push((marks[h - 1] as number) + pieces);
  }
  return { strands: strands.map((out) => Float64Array.from(out)), marks };
}

export function middle(strands: readonly Float64Array[]): Float64Array {
  const total = new Float64Array((strands[0] as Float64Array).length);
  for (const points of strands) {
    for (let i = 0; i < total.length; i++) {
      total[i] = (total[i] as number) + (points[i] as number) / strands.length;
    }
  }
  return total;
}

/** Between two places in space, the curve is known better than a straight line. */
function smoothKnown(points: Float64Array, known: Uint8Array | undefined): Float64Array {
  if (!known) return points;
  const out: number[] = [];
  const count = points.length / 3;
  for (let i = 0; i < count - 1; i++) {
    const own = known[i] && known[i + 1];
    const from = own && i > 0 && known[i - 1] ? i - 1 : i;
    const to = own && i + 2 < count && known[i + 2] ? i + 2 : i + 1;
    const cut = points.slice(from * 3, (to + 1) * 3);
    const pieces = own ? 6 : 1;
    for (let k = 0; k < pieces; k++) {
      const point = new Float64Array(3);
      curve(cut, cut.length / 3, i - from, k / pieces, point, 0);
      out.push(...point);
    }
  }
  out.push(...points.slice(-3));
  return Float64Array.from(out);
}

function joined(ranges: readonly Range[]): Range[] {
  const out: Range[] = [];
  for (const range of [...ranges].sort((a, b) => a.from - b.from)) {
    const before = out.at(-1);
    if (before && range.from <= before.to + 1) {
      out[out.length - 1] = { from: before.from, to: Math.max(before.to, range.to) };
    } else out.push(range);
  }
  return out;
}

/** The point of a line at a whole place of its path. */
function indexOf(along: Float64Array, first: number, place: number): number {
  let i = first;
  while (i < along.length - 1 && (along[i] as number) < place - 1e-9) i++;
  return i;
}

/** The same between two points. */
function placeIn(along: Float64Array, first: number, place: number): number {
  const i = indexOf(along, first, place);
  if (i === first) return i;
  const [a, b] = [along[i - 1] as number, along[i] as number];
  return b > a ? i - 1 + Math.min(1, (place - a) / (b - a)) : i;
}

function pointIn(points: Float64Array, at: number): number[] {
  const i = Math.min(Math.floor(at), points.length / 3 - 1);
  const t = at - i;
  const next = Math.min(i + 1, points.length / 3 - 1);
  return [0, 1, 2].map((axis) => {
    const from = points[i * 3 + axis] as number;
    return from + ((points[next * 3 + axis] as number) - from) * t;
  });
}

const flatten = (points: readonly Vec3[]) =>
  Float64Array.from(points.flatMap(({ x, y, z }) => [x, y, z]));

const round = (value: number) => Math.round(value / ROUNDING) * ROUNDING;
const rounded = (points: ArrayLike<number>) => Float64Array.from(points, round);

function read(points: Float64Array, i: number): Vec3 {
  return {
    x: points[i * 3] as number,
    y: points[i * 3 + 1] as number,
    z: points[i * 3 + 2] as number,
  };
}
