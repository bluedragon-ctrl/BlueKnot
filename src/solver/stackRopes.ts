import type { Vec3 } from '../model/geometry.ts';
import type { Network, NetworkNode } from '../model/network.ts';
import { type Crossing, type RopeSpec, ropeWidth } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { cross, length } from '../shapes/vector.ts';
import type { RopeLine } from './layRopes.ts';

/** A raised rope comes back down over this many times the height it was raised by. */
const RAMP = 5;
/** Ropes raised higher than this many strands come down more steeply instead. */
const RAMP_LIMIT = 3;
/** A stored crossing applies to contacts this close to it, in places along the path. */
const SAME_CROSSING = 10;
/** Ropes count as stacked when none has to rise by more than this, in centimetres. */
const STILL = 1e-4;
const MAX_ROUNDS = 50;
/**
 * A rope can be this many strands inside a knot's edge and still pass under a rope there. A hook
 * pulled tight against a knot rests on that edge, and must not change sides.
 */
const KNOT_EDGE = 0.5;

/** Something ropes can lie on or under. Its points are never moved. */
interface Layer {
  readonly rope: string | undefined;
  /** Only for the front of a knot: the ropes it holds. */
  readonly holds?: readonly string[];
  readonly points: Float64Array;
  readonly count: number;
  readonly strands: number;
  readonly thickness: number;
  /** Height of each point's centre above the surface before raising. */
  readonly base: Float64Array;
  readonly lifted: Float64Array;
  /** Length of rope before each point. */
  readonly travelled: Float64Array;
  /** Points held by a knot, which cannot rise. */
  readonly tied: ReadonlySet<number>;
  /** Points with another rope on top, which holds them down. */
  readonly pressed: Set<number>;
  /** 1 for points whose place was worked out in 3D, where nothing has to be raised any more. */
  readonly known?: Uint8Array | undefined;
  /** All of them were, or it is a knot, which never moves. */
  readonly isKnown: boolean;
}

/** The upper rope's point has to be `clearance` above a place on the lower rope. */
interface Contact {
  readonly upper: Layer;
  readonly index: number;
  readonly lower: Layer;
  /** The lower place lies between point `piece` and the next, `t` of the way. */
  readonly piece: number;
  readonly t: number;
  readonly clearance: number;
}

/**
 * Raises ropes where they pass over others.
 *
 * What lies on top is never read from positions. A wrapped rope lies over everything fixed, over
 * ropes wrapped before it and over its own earlier turns, except at crossings stored as `under`.
 * Knots are tied tight, so nothing passes under them. Lines that stay down are returned as is.
 */
export function stackRopes(
  network: Network,
  part: ShapePart,
  lines: readonly RopeLine[],
): RopeLine[] {
  const layers = lines.map((line) => asLayer(line, network, part));
  const knots = knotFronts(network, part);
  const below = [...knots, ...layers.filter((_, i) => !lines[i]?.along)];
  const contacts: Contact[] = [];
  lines.forEach((line, i) => {
    if (!line.along) return;
    const layer = layers[i] as Layer;
    addContacts(contacts, line, layer, below, network, part);
    below.push(layer);
  });

  for (const { lower, piece } of contacts) lower.pressed.add(piece).add(piece + 1);
  for (const layer of layers) comeDown(layer);

  if (!stack(contacts)) {
    // In a tight knot, ropes can lie on each other in a circle. No height is right then, so none
    // gets higher than all that lies below it there.
    for (const layer of layers) {
      layer.lifted.fill(0);
      comeDown(layer);
    }
    stack(contacts, highestLifts(contacts));
  }
  return lines.map((line, i) => withHeights(line, layers[i] as Layer, part));
}

/** Raises ropes until each lies on what is below it. Returns false if that never ends. */
function stack(contacts: readonly Contact[], limits?: ReadonlyMap<Layer, Float64Array>): boolean {
  for (let round = 0; round < MAX_ROUNDS; round++) {
    let moved = false;
    for (const { upper, index, lower, piece, t, clearance } of contacts) {
      if (upper.tied.has(index)) continue;
      const from = heightOf(lower, piece);
      const height = from + (heightOf(lower, piece + 1) - from) * t + clearance;
      const limit = limits?.get(upper)?.[index] ?? Number.POSITIVE_INFINITY;
      const lift = Math.min(height - (upper.base[index] as number), limit);
      if (lift <= (upper.lifted[index] as number) + STILL) continue;
      raise(upper, index, lift);
      moved = true;
    }
    if (!moved) return true;
  }
  return false;
}

/** For each point, how high it would lie on top of every rope that is directly below it. */
function highestLifts(contacts: readonly Contact[]): Map<Layer, Float64Array> {
  const limits = new Map<Layer, Float64Array>();
  const seen = new Map<Layer, Map<number, Contact[]>>();
  for (const contact of contacts) {
    const { upper, index } = contact;
    const points = seen.get(upper) ?? new Map<number, Contact[]>();
    seen.set(upper, points.set(index, [...(points.get(index) ?? []), contact]));
  }
  for (const [upper, points] of seen) {
    const own = new Float64Array(upper.count);
    limits.set(upper, own);
    for (const [index, below] of points) {
      let ground = 0;
      let height = 0;
      below.forEach(({ lower, piece, clearance }, i) => {
        ground = Math.max(ground, lower.base[piece] as number);
        // Pieces next to each other are the same pass of a rope.
        const same = below.findIndex((c) => c.lower === lower && Math.abs(c.piece - piece) <= 3);
        if (same === i) height += clearance;
      });
      own[index] = ground + height - (upper.base[index] as number);
    }
  }
  return limits;
}

/** Rope this close behind a point is the same stretch, not an earlier turn. In centimetres. */
export function sameStretch(rope: RopeSpec): number {
  return Math.max(4, 3 * ropeWidth(rope));
}

/** Whether a wrapped rope at this point would touch a knot, and so has to go over it. */
export function touchesKnot(
  network: Network,
  part: ShapePart,
  rope: RopeSpec,
  point: Vec3,
): boolean {
  const normal = part.normal(point);
  return [...network.nodes.values()].some((node) => {
    if (node.kind !== 'knot') return false;
    const { half, thickness, centre } = knotSize(node, network, part);
    const away = flatten(
      { x: point.x - centre.x, y: point.y - centre.y, z: point.z - centre.z },
      normal,
    );
    const sideways = length({ x: away.x, y: 0, z: away.z });
    const room = ropeWidth(rope) / 2 - KNOT_EDGE * thickness;
    return Math.abs(away.y) < 1.5 * thickness + room && sideways < half + thickness + room;
  });
}

/**
 * Leaves out crossings under other ropes where a knot is in the way, for example after choosing
 * thicker rope. The rope goes over there. `pointAt` finds a place along the path.
 */
export function possibleCrossings(
  network: Network,
  part: ShapePart,
  rope: RopeSpec,
  crossings: readonly Crossing[],
  pointAt: (at: number) => Vec3,
): Crossing[] {
  return crossings.filter(
    ({ under, rope: other, at }) =>
      !under || other === rope.id || !touchesKnot(network, part, rope, pointAt(at)),
  );
}

/** The crossings of a loose rope as they can be laid, without those under a knot. */
export function laidCrossings(line: RopeLine, network: Network, part: ShapePart): Crossing[] {
  const rope = network.ropes.get(line.rope) as RopeSpec;
  const along = line.along as Float64Array;
  const stored = network.sections.find((s) => s.rope === line.rope && s.route)?.crossings ?? [];
  return possibleCrossings(network, part, rope, stored, (at) => {
    const index = along.findIndex((place) => place >= at);
    const point = read(line.points, index < 0 ? along.length - 1 : index);
    // As it lies on the surface, so that the answer is the same for a rope that was raised.
    const { x, y, z } = part.normal(point);
    const down = part.distance(point) - rope.thickness / 2;
    return { x: point.x - x * down, y: point.y - y * down, z: point.z - z * down };
  });
}

function asLayer(line: RopeLine, network: Network, part: ShapePart): Layer {
  const { strands, thickness } = network.ropes.get(line.rope) as RopeSpec;
  const { points } = line;
  const count = points.length / 3;
  const travelled = new Float64Array(count);
  for (let i = 1; i < count; i++) {
    const p = read(points, i - 1);
    const q = read(points, i);
    travelled[i] =
      (travelled[i - 1] as number) + length({ x: q.x - p.x, y: q.y - p.y, z: q.z - p.z });
  }
  const tied = line.sections.filter((s) => network.nodes.get(s.to)?.kind === 'knot');
  // The part of a loose rope that is always fixed was an obstacle in 3D as well.
  const start = line.along ? (line.sections.at(-1)?.first ?? 0) : 0;
  const known = line.space?.known.map((k, i) => (i < start ? (line.space?.known[start] ?? 0) : k));
  return {
    rope: line.rope,
    points,
    count,
    strands,
    thickness,
    base: Float64Array.from({ length: count }, (_, i) => part.distance(read(points, i))),
    lifted: new Float64Array(count),
    travelled,
    tied: new Set(tied.map((s) => s.last)),
    pressed: new Set(),
    known,
    isKnown: known?.every((k) => k === 1) ?? false,
  };
}

/** Rope laid on from a place in space comes down to the surface gently. */
function comeDown({ known, base, thickness, travelled, lifted, count }: Layer) {
  if (!known) return;
  for (const way of [-1, 1]) {
    for (let from = 0; from < count; from++) {
      if (!known[from] || known[from + way] !== 0) continue;
      const height = (base[from] as number) - thickness / 2;
      const reach = RAMP * Math.min(height, RAMP_LIMIT * thickness);
      for (let k = from + way; k >= 0 && k < count && !known[k]; k += way) {
        const near = 1 - Math.abs((travelled[k] as number) - (travelled[from] as number)) / reach;
        if (!(near > 0)) break;
        lifted[k] = Math.max(lifted[k] as number, height * near * near);
      }
    }
  }
}

function heightOf({ base, lifted }: Layer, index: number): number {
  return (base[index] as number) + (lifted[index] as number);
}

/**
 * Lifts a point, and the rope on both sides of it so that it comes down gently.
 *
 * Rope held down by another one is not lifted along. In a hook, the ropes would otherwise keep
 * raising each other.
 */
function raise(layer: Layer, index: number, lift: number) {
  const { lifted, travelled, thickness, count, tied, pressed, known } = layer;
  // New rope lifts itself, but not the rope before it that already has its place in space.
  const stays = (k: number) => tied.has(k) || pressed.has(k) || (known?.[k] && !known[index]);
  lifted[index] = lift;
  const reach = RAMP * Math.min(lift, RAMP_LIMIT * thickness);
  for (const way of [-1, 1]) {
    for (let k = index + way; k >= 0 && k < count && !stays(k); k += way) {
      const away = Math.abs((travelled[k] as number) - (travelled[index] as number));
      const near = 1 - away / reach;
      if (near <= 0) break;
      lifted[k] = Math.max(lifted[k] as number, lift * near * near);
    }
  }
}

function withHeights(line: RopeLine, { lifted }: Layer, part: ShapePart): RopeLine {
  if (lifted.every((lift) => lift === 0)) return line;
  const raised = (old: Float64Array) => {
    const points = old.slice();
    lifted.forEach((lift, i) => {
      if (lift === 0) return;
      const { x, y, z } = part.normal(read(line.points, i));
      points[i * 3] = (points[i * 3] as number) + x * lift;
      points[i * 3 + 1] = (points[i * 3 + 1] as number) + y * lift;
      points[i * 3 + 2] = (points[i * 3 + 2] as number) + z * lift;
    });
    return points;
  };
  const { space } = line;
  return {
    ...line,
    points: raised(line.points),
    ...(space && { space: { ...space, strands: space.strands.map(raised) } }),
  };
}

/** Finds all places where a wrapped rope touches what was there before it. */
function addContacts(
  contacts: Contact[],
  line: RopeLine,
  own: Layer,
  below: readonly Layer[],
  network: Network,
  part: ShapePart,
): void {
  const along = line.along as Float64Array;
  const rope = network.ropes.get(line.rope) as RopeSpec;
  const crossings = laidCrossings(line, network, part);

  const add = (index: number, lower: Layer, meeting: Meeting) => {
    const { piece, t, clearance } = meeting;
    // Both were worked out together.
    if (own.known?.[index] && (lower.isKnown || lower.known?.[piece])) return;
    const place = along[index] as number;
    const other = lower === own ? (along[piece] as number) : undefined;
    if (lower.rope !== undefined && isUnder(crossings, lower.rope, place, other)) {
      // Both ends of the piece above have to clear this rope.
      for (const end of [piece, piece + 1]) {
        contacts.push({ upper: lower, index: end, lower: own, ...pieceAt(own, index), clearance });
      }
    } else {
      contacts.push({ upper: own, index, lower, piece, t, clearance });
    }
  };

  const stretch = sameStretch(rope);
  let earlier = 0;
  const lowers = [...below, own];
  const offsetsTo = new Map(lowers.map((lower) => [lower, strandOffsets(own, lower)]));
  /** What the point before met. */
  const before = new Map<Layer, Meeting[]>();
  for (let i = 0; i < own.count; i++) {
    const at = own.travelled[i] as number;
    while (at - (own.travelled[earlier + 1] as number) > stretch) earlier++;
    const point = read(own.points, i);
    const normal = part.normal(point);
    for (const lower of lowers) {
      if (own.known?.[i] && lower.isKnown) continue;
      // On its way under a rope beside the knot that holds it, a rope only leans on the knot's edge.
      const isBeside = lower.holds?.some((id) =>
        isUnder(crossings, id, along[i] as number, undefined),
      );
      if (isBeside && !touchesKnot(network, part, rope, point)) continue;
      const touching = (own.thickness + lower.thickness) / 2;
      const passes = before.get(lower) ?? [];
      const offsets = offsetsTo.get(lower) as number[];
      const now: Meeting[] = [];
      meet(point, normal, own, lower, lower === own ? earlier + 1 : lower.count, (meeting) => {
        add(i, lower, meeting);
        now.push(meeting);
        // A strand was crossed since the point before. Both points are beside it, where less height
        // would do, but the rope between them has to clear the strand in full.
        const isCrossed = passes.some(
          (p) =>
            Math.abs(p.piece - meeting.piece) <= 1 &&
            offsets.some((by) => p.away + by >= 0 !== meeting.away + by >= 0),
        );
        if (!isCrossed) return;
        for (const end of [i - 1, i]) add(end, lower, { ...meeting, clearance: touching });
      });
      before.set(lower, now);
    }
  }
}

function pieceAt({ count }: Layer, index: number): { piece: number; t: number } {
  return index < count - 1 ? { piece: index, t: 0 } : { piece: index - 1, t: 1 };
}

/** What the nearest stored crossing with a rope says, or over when there is none. */
export function isUnder(
  crossings: readonly Crossing[],
  rope: string,
  at: number,
  other: number | undefined,
): boolean {
  let nearest = SAME_CROSSING;
  let under = false;
  for (const crossing of crossings) {
    if (crossing.rope !== rope) continue;
    const away =
      Math.abs(crossing.at - at) +
      (other === undefined ? 0 : Math.abs((crossing.with ?? other) - other));
    if (away >= nearest) continue;
    nearest = away;
    under = crossing.under;
  }
  return under;
}

export interface Meeting {
  /** The place lies between point `piece` and the next, `t` of the way. */
  readonly piece: number;
  readonly t: number;
  /** Height between the two centres when one rope lies on the other. */
  readonly clearance: number;
  /** Sideways distance between the centres, negative on the right of the other rope. */
  readonly away: number;
}

type Band = Pick<Layer, 'points' | 'strands' | 'thickness'>;

/** Sideways distances from each strand of one rope to each of another, with their centres in line. */
function strandOffsets(a: Omit<Band, 'points'>, b: Omit<Band, 'points'>): number[] {
  return Array.from({ length: a.strands * b.strands }, (_, i) => {
    const mine = (i % a.strands) - (a.strands - 1) / 2;
    const theirs = Math.floor(i / a.strands) - (b.strands - 1) / 2;
    return mine * a.thickness - theirs * b.thickness;
  });
}

/** Reports every piece of `other` that a rope at `point` touches, looking down on the surface. */
export function meet(
  point: Vec3,
  normal: Vec3,
  rope: Pick<Band, 'strands' | 'thickness'>,
  other: Band,
  count: number,
  found: (meeting: Meeting) => void,
): void {
  const { points, strands, thickness } = other;
  let offsets: number[] | undefined;
  const touching = (rope.thickness + thickness) / 2;
  const reach = (rope.strands * rope.thickness + strands * thickness) / 2;
  // Points can be up to a few centimetres apart in every direction, so stay on the safe side.
  const far = reach + 4;
  for (let i = 0; i < count - 1; i++) {
    const ax = (points[i * 3] as number) - point.x;
    const ay = (points[i * 3 + 1] as number) - point.y;
    const az = (points[i * 3 + 2] as number) - point.z;
    if (Math.abs(ay) > far || Math.abs(ax) > far || Math.abs(az) > far) continue;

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
    let clearance = -1;
    offsets ??= strandOffsets(rope, other);
    for (const by of offsets) {
      const offset = beside + by;
      const inside = touching * touching - offset * offset;
      if (inside > 0) clearance = Math.max(clearance, Math.sqrt(inside));
    }
    if (clearance < 0) continue;
    const side = cross(normal, along);
    const isRight = a.x * side.x + a.y * side.y + a.z * side.z > 0;
    found({ piece: i, t, clearance, away: isRight ? -beside : beside });
  }
}

export function knotSize(node: NetworkNode, network: Network, part: ShapePart) {
  const ropes = node.ropes.map((id) => network.ropes.get(id) as RopeSpec);
  return {
    thickness: Math.max(...ropes.map((rope) => rope.thickness)),
    half: ropes.reduce((sum, rope) => sum + ropeWidth(rope), 0) / 2,
    centre: part.toPoint(node.at),
  };
}

/** The turns across the front of each knot, which wrapped ropes have to pass over. */
function knotFronts(network: Network, part: ShapePart): Layer[] {
  return [...network.nodes.values()]
    .filter((node) => node.kind === 'knot')
    .flatMap((node) => {
      const { thickness, half, centre } = knotSize(node, network, part);
      const out = part.normal(centre);
      // Knots are drawn upright, so their turns run sideways.
      const side = cross({ x: 0, y: 1, z: 0 }, out);
      const height = 1.5 * thickness;
      return [-1, 0, 1].map((turn): Layer => {
        const points = Float64Array.from(
          [-half, 0, half].flatMap((x) => [
            centre.x + side.x * x + out.x * height,
            centre.y + turn * thickness,
            centre.z + side.z * x + out.z * height,
          ]),
        );
        return {
          rope: undefined,
          holds: node.ropes,
          points,
          count: 3,
          strands: 1,
          thickness,
          base: Float64Array.from([0, 1, 2], (i) => part.distance(read(points, i))),
          lifted: new Float64Array(3),
          travelled: Float64Array.of(0, half, 2 * half),
          tied: new Set(),
          pressed: new Set(),
          isKnown: true,
        };
      });
    });
}

function read(points: Float64Array, index: number): Vec3 {
  const i = index * 3;
  return { x: points[i] as number, y: points[i + 1] as number, z: points[i + 2] as number };
}

/** Removes the part of a direction that points away from the surface. */
function flatten(v: Vec3, normal: Vec3): Vec3 {
  const up = v.x * normal.x + v.y * normal.y + v.z * normal.z;
  return { x: v.x - normal.x * up, y: v.y - normal.y * up, z: v.z - normal.z * up };
}
