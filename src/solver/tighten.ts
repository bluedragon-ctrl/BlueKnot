import type { Vec3 } from '../model/geometry.ts';
import type { Network, Opening, Pin } from '../model/network.ts';
import { type Crossing, type RopeSpec, ropeWidth } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { cross, length, subtract } from '../shapes/vector.ts';
import { bendRadius, keepRound, spreadEvenly } from './bend.ts';
import { createGivingWay } from './givingWay.ts';
import { pathLength, pointScale, type RopeLine } from './layRopes.ts';
import type { Passage, Passages } from './passing.ts';
import { between, distanceBetween, type Route } from './route.ts';
import { isUnder, knotSize, sameStretch, touchesKnot } from './stackRopes.ts';

/** Distance between rope points before tightening, in centimetres. They move closer later. */
export const SPACING = 0.75;
/**
 * Loops of a narrower rope get no smaller than those of a rope this wide, in centimetres. With
 * points this far apart, crossings in smaller loops would get lost.
 */
export const NARROWEST = 0.8;
/** Furthest a point moves in one round to straighten the rope, in centimetres. */
const MAX_MOVE = 0.15;
/** Furthest ropes push each other in one round, so that overlapping ropes part gently. */
const MAX_PUSH = 0.12;
/** Above 1 points overshoot a little, which straightens long stretches in far fewer rounds. */
const OVERSHOOT = 1.7;
/** Sharp bends are opened this often in a round, as each time can sharpen another a little. */
const BENDS = 3;
/** Pairs this much further apart than touching are looked at, so the list lasts some rounds. */
const MARGIN = 2.5;
/** The list of close pairs is renewed after points have moved this far. */
const LIST_LASTS = 0.4;
/** A crossing can shift this far in one round, in points along both ropes together. */
const SHIFT = 8;
/** Crossings this close, in points along both ropes together, may be the same one. */
const SAME = 6;
/**
 * Crossings of a hand-tied knot stay this many rope widths apart. Ropes lie in layers, so each
 * crossing needs some room of its own.
 */
const KNOT_ROOM = 1.6;
/** Ropes touch when they are no further apart than this many times touching exactly. */
const TOUCHING = 1.1;
/** The rope is tight when this many rounds shorten it by less than `TIGHT_GAIN`. */
const TIGHT_ROUNDS = 80;
const TIGHT_GAIN = 0.02;
/** A held place moves this far in one round, in centimetres. */
const DRAG_MOVE = 0.25;
/** Ropes stop a held one with pushes this large. Smaller than its moves, and it would get across. */
const DRAG_PUSH = 0.4;
/** How much a round straightens the rope beside a held place, compared to tightening. */
const DRAG_STRAIGHTEN = 0.3;
/**
 * Rope that follows the held place at least this much passes ropes as well. Rope further away
 * stops at them, so that a pull does not cross ropes far from the hand.
 */
const PASSES = 0.3;
/** Rope that follows less than this counts as staying where it is. */
const FOLLOWS = 0.05;
/** A loop belongs to a passage that began this close to its crossings, in centimetres. */
const NEAR = 8;
/** How often a round pushes a turn open that has a loop pulled through it. Less lets it collapse. */
const THREADED_PUSHES = 3;

/**
 * Rope lengths can differ by less than this between browsers, in centimetres. Without it, a stored
 * amount can seem just out of reach, which costs a whole round more.
 */
const ROUNDING = 1e-9;

/** What is held while dragging, and where it goes. */
export interface Hand {
  /** The held point. */
  readonly index: number;
  readonly target: Vec3;
  /** Rope this close to the held point follows it, in centimetres. */
  readonly reach: number;
  /** What the held rope passes. New crossings appear only there. */
  readonly passages: Passages;
  /** For each point of the rope, its place along the rope before the drag, in centimetres. */
  readonly ownAt: readonly number[];
}

export interface Tightened {
  readonly route: Route;
  readonly crossings: readonly Crossing[];
  /** Rope taken out so far, in centimetres. */
  readonly amount: number;
  /** Nothing more can be taken out. */
  readonly tight: boolean;
  /** Sections the rope is hooked on, as they lie now. */
  readonly openings: readonly Opening[];
  /** Whether such a section still has rope to spare. */
  readonly canGive: boolean;
  /** The pins it was given, counted along the new route. */
  readonly pins: readonly Pin[];
}

export interface Tightener {
  /** Takes out rope until `amount` is reached in total, but works no more than `maxRounds`. */
  tightenTo(amount: number, maxRounds?: number): Tightened;
  /** Whether the rope lies snugly around something it is hooked on. */
  isTouching(): boolean;
  /**
   * Moves a point a little towards a target, instead of tightening. Rope close to it follows,
   * and everything else stays. Returns false when a crossing would change in a way that is not
   * allowed. Nothing has moved then.
   */
  drag(hand: Hand): boolean;
  /** How the rope lies now, also when it got longer. */
  current(): Pick<Tightened, 'route' | 'crossings'>;
}

export interface TightenInput {
  readonly network: Network;
  readonly part: ShapePart;
  readonly rope: string;
  readonly route: Route;
  readonly crossings: readonly Crossing[];
  /** Ropes that were there before. Only sections that the rope is hooked on give way. */
  readonly others: readonly RopeLine[];
  /** Stretches that stay where they are when tightening, from one whole place to another. */
  readonly pins?: readonly Pin[];
  /** Pulled at its end, so everything before the last pin stays too. */
  readonly fromEnd?: boolean;
  /** Uses the places of the route as rope points, so that rope that does not move stays exactly. */
  readonly keepPlaces?: boolean;
}

/** What the rope can touch: another rope, or its own earlier part. */
interface Strand {
  readonly rope: string;
  readonly points: Float64Array;
  readonly count: number;
  readonly own: boolean;
  /** Points of a narrow rope are closer together. Multiplied by this, their numbers compare. */
  readonly scale: number;
  /** Distance between the centre lines of the two ropes lying side by side. */
  readonly reach: number;
  /** Length of rope before each point. Only for other ropes. */
  readonly travelled: Float64Array;
  /** For each point of the tightened rope, the numbers of nearby pieces, in order. */
  near: number[][];
}

/** The tightened rope meets a strand between points `at` and `at + 1`, and so on. */
interface Meet {
  readonly strand: Strand;
  readonly at: number;
  readonly with: number;
  /** Side of the strand the rope is on afterwards. */
  readonly side: 1 | -1;
  readonly under: boolean;
  /** As in `Crossing`. */
  readonly idle?: true;
}

/** Two crossings with the same strand, with the rope turning back in between. */
interface Turn {
  readonly first: Meet;
  readonly second: Meet;
}

interface Place {
  readonly piece: number;
  readonly t: number;
  /** Distance to the strand, positive on its `side`. */
  readonly away: number;
  /** Unit direction along the surface, across the strand. */
  readonly across: Vec3;
}

/**
 * Pulls slack out of a rope lying on the surface, while both ends stay where they are.
 *
 * The rope shortens in small rounds and slides without grip. What it may do follows from its
 * crossings alone. Turning back across a rope with both crossings over, or both under, holds
 * nothing and slides off. With one over and one under the rope is hooked, and stays. Where there
 * is no crossing, ropes stop each other sideways.
 *
 * Other ropes stay still, except where this one is hooked on a section with slack. That section
 * gives way until it is taut, and pushes its neighbours aside.
 *
 * Pinned rope stays exactly where it is, and so holds what it is wrapped around.
 *
 * The result after taking out a given amount does not depend on how the work was divided.
 */
export function createTightener(input: TightenInput): Tightener {
  const { network, part } = input;
  const spec = network.ropes.get(input.rope) as RopeSpec;
  const { points, along, pins } = (input.keepPlaces ? placesAsPoints : dividePlaces)(
    input.route,
    part,
    spec.thickness / 2,
    input.pins ?? [],
  );
  const count = points.length / 3;
  const last = count - 1;
  const lift = spec.thickness / 2;
  const width = ropeWidth(spec);
  /** Size of the rope where it forms loops. */
  const loopWidth = Math.max(width, NARROWEST);
  const radius = bendRadius(spec) * (loopWidth / width);
  const stretch = sameStretch(spec);

  const others = input.others.map((line) => ({ ...line, points: line.points.slice() }));
  const giving = createGivingWay(network, part, others);
  const strands: Strand[] = [
    ...others.map((line) => ({
      rope: line.rope,
      points: line.points,
      count: line.points.length / 3,
      own: false,
      scale: pointScale(network.ropes.get(line.rope) as RopeSpec),
      reach: (width + ropeWidth(network.ropes.get(line.rope) as RopeSpec)) / 2,
      travelled: lengthsBefore(line.points),
      near: [],
    })),
    {
      rope: input.rope,
      points,
      count,
      own: true,
      scale: 1,
      reach: width,
      travelled: new Float64Array(),
      near: [],
    },
  ];
  const knots = [...network.nodes.values()]
    .filter((node) => node.kind === 'knot')
    .map((node) => {
      const { half, thickness, centre } = knotSize(node, network, part);
      const out = part.normal(centre);
      return {
        ropes: node.ropes,
        centre,
        out,
        side: cross({ x: 0, y: 1, z: 0 }, out),
        halfWidth: half + thickness + width / 2,
        halfHeight: 1.5 * thickness + width / 2,
      };
    });
  const posts = [...network.nodes.values()]
    .filter((node) => node.kind === 'anchor' && !node.ropes.includes(input.rope))
    .map((node) => part.toPoint(node.at));

  const travelled = new Float64Array(count);
  const before = new Float64Array(points.length);
  const frozen = new Uint8Array(count);
  frozen[0] = frozen[last] = 1;
  // A hand moves pinned rope as well, and takes the pins along.
  const holding = input.keepPlaces ? [] : pins;
  for (const { from, to } of holding) frozen.fill(1, from, to + 1);
  /** A pull at the end reaches no further than this point. */
  const lastPinned = holding.at(-1)?.to ?? 0;
  if (input.fromEnd) frozen.fill(1, 0, lastPinned + 1);
  /** While dragging: how much each point follows the held one, from 0 to 1. */
  let follows: Float64Array | undefined;
  let maxPush = MAX_PUSH;
  let hand: Hand | undefined;
  /** While dragging: rope that should go under another, and touches it without crossing it yet. */
  let touches = new Map<Passage, Meet & { readonly away: number }>();
  const isStill = (i: number) => frozen[i] === 1 || follows?.[i] === 0;
  const isLoose = (i: number) => !isStill(i) && follows?.[i] !== 1;

  /**
   * Which passage a meeting of the held rope belongs to. With `towards`, the direction from the
   * other rope to this one, a new passage can open when the hand moves against it.
   */
  const passageAt = (strand: Strand, at: number, other: number, towards?: Vec3) => {
    if (!hand || !follows) return undefined;
    const mine = mix(follows, at);
    const theirs = strand.own ? mix(follows, other) : 0;
    // An earlier part of the rope can be the one that is held.
    const isLater = mine >= theirs;
    const place = strand.own ? mix(hand.ownAt, isLater ? other : at) : mix(strand.travelled, other);
    // Beyond a rope it was pulled across, the tip of a loop can meet another part of that rope.
    const across = isLater ? heldLoops.filter((loop) => isAtTip(loop, strand, at)) : [];
    if (across.some(({ first, second }) => isWithin(other, first.with, second.with))) {
      return undefined;
    }
    const behind = new Set(across.flatMap(({ passage }) => passage ?? []));
    let passage = hand.passages.find(strand.rope, place, behind);
    // Rope that moves along with the hand is part of the same loop, and no rope to cross.
    const isOther = Math.min(mine, theirs) < FOLLOWS;
    if (!passage && towards && Math.max(mine, theirs) >= PASSES && isOther) {
      const closing = dot(handWay(pointOn(points, at)), towards) * (isLater ? -1 : 1);
      if (closing > 0) passage = hand.passages.open(strand.rope, place);
    }
    return passage && { passage, isLater };
  };
  /** Loops held at their tip, with the passage that brought them across the other rope. */
  let heldLoops: readonly (Turn & { readonly passage: Passage | undefined })[] = [];
  const isAtTip = ({ first, second }: Turn, strand: Strand, at: number) =>
    first.strand === strand && at > first.at && at < second.at;
  /** Whether a loop crosses the other rope around where this passage began. */
  const isNear = (passage: Passage, { first, second }: Turn) => {
    const { strand } = first;
    const [a, b] = [first.with, second.with].map((n) =>
      strand.own ? mix((hand as Hand).ownAt, n) : mix(strand.travelled, n),
    ) as [number, number];
    return passage.at > Math.min(a, b) - NEAR && passage.at < Math.max(a, b) + NEAR;
  };
  /** The way the hand goes, over the surface at a point. */
  let handWay = (_: Vec3): Vec3 => ({ x: 0, y: 0, z: 0 });

  const measure = () => {
    for (let i = 1; i < count; i++) {
      travelled[i] = (travelled[i - 1] as number) + pathLength(points, i - 1, i);
    }
    return travelled[last] as number;
  };

  const findNear = () => {
    for (const strand of strands) {
      const far = strand.reach + MARGIN;
      strand.near = Array.from({ length: count }, (_, i) => {
        const list: number[] = [];
        const x = points[i * 3] as number;
        const y = points[i * 3 + 1] as number;
        const z = points[i * 3 + 2] as number;
        const end = strand.own ? i - 1 : strand.count - 1;
        for (let k = 0; k < end; k++) {
          const dy = (strand.points[k * 3 + 1] as number) - y;
          if (dy > far || dy < -far) continue;
          const dx = (strand.points[k * 3] as number) - x;
          const dz = (strand.points[k * 3 + 2] as number) - z;
          if (dx * dx + dy * dy + dz * dz < far * far) list.push(k);
        }
        return list;
      });
    }
  };

  /** Whether two places on the rope itself are far enough apart along it to touch. */
  const isSeparate = (strand: Strand, i: number, k: number) =>
    !strand.own || (travelled[i] as number) - (travelled[k + 1] as number) > smallest;
  /** Length of the smallest loop. A little less when the rope has a smaller one already. */
  let smallest = stretch;

  /**
   * Finds where the rope crosses strands, looking down on the surface.
   *
   * Every piece is compared on the same flat map, with the ends of neighbouring pieces treated
   * alike. So lines that touch or run along each other are never counted once too often or too
   * little, which would look like a crossing that can slip off.
   */
  const findMeets = (): Omit<Meet, 'under'>[] => {
    const found: Omit<Meet, 'under'>[] = [];
    const mine = mapPoints(points, part);
    for (const strand of strands) {
      const theirs = strand.own ? mine : mapPoints(strand.points, part);
      for (let i = 0; i < last; i++) {
        for (const k of strand.near[i] as number[]) {
          if (!isSeparate(strand, i, k)) continue;
          const from = sideOf(theirs, k, mine, i);
          const to = sideOf(theirs, k, mine, i + 1);
          if (from >= 0 === to >= 0) continue;
          const start = sideOf(mine, i, theirs, k);
          const end = sideOf(mine, i, theirs, k + 1);
          if (start >= 0 === end >= 0) continue;
          found.push({
            strand,
            at: i + from / (from - to),
            with: k + start / (start - end),
            side: to >= 0 ? 1 : -1,
          });
        }
      }
    }
    return found.sort((a, b) => a.at - b.at);
  };

  /** Nearest place of each separate pass of a strand along point `i`. */
  const placesBeside = (strand: Strand, i: number): Place[] => {
    const places: Place[] = [];
    const point = read(points, i);
    const normal = part.normal(point);
    let best: Place | undefined;
    let previous = -2;
    for (const k of strand.near[i] as number[]) {
      if (!isSeparate(strand, i, k)) continue;
      if (k !== previous + 1 && best) {
        places.push(best);
        best = undefined;
      }
      previous = k;
      const place = placeOn(strand.points, k, point, normal);
      if (place && (!best || Math.abs(place.away) < Math.abs(best.away))) best = place;
    }
    if (best) places.push(best);
    return places;
  };

  const shift = (i: number, by: Vec3, amount: number) => {
    if (i < 0 || i > last || isStill(i)) return;
    points[i * 3] = (points[i * 3] as number) + by.x * amount;
    points[i * 3 + 1] = (points[i * 3 + 1] as number) + by.y * amount;
    points[i * 3 + 2] = (points[i * 3 + 2] as number) + by.z * amount;
  };
  /** Moves the rope at a place between two points, and a little of the rope beside it. */
  const shiftAt = (at: number, by: Vec3, amount: number) => {
    const i = Math.floor(at);
    shift(i - 1, by, amount / 2);
    shift(i, by, amount);
    shift(i + 1, by, amount);
    shift(i + 2, by, amount / 2);
  };
  const keepOutside = (i: number) => {
    const point = read(points, i);
    const depth = lift - part.distance(point);
    if (depth > 0) shift(i, part.normal(point), depth);
  };

  const straighten = (round: number, strength = 1) => {
    for (let n = 1; n < last; n++) {
      // Changing direction each round treats both ends alike.
      const i = round % 2 === 0 ? n : last - n;
      if (!isLoose(i)) continue;
      const a = read(points, i - 1);
      const p = read(points, i);
      const b = read(points, i + 1);
      const by = {
        x: (a.x + b.x) / 2 - p.x,
        y: (a.y + b.y) / 2 - p.y,
        z: (a.z + b.z) / 2 - p.z,
      };
      const size = length(by);
      if (size === 0) continue;
      const share = strength * (follows?.[i] ?? 1);
      shift(i, by, Math.min(OVERSHOOT, MAX_MOVE / size) * share);
      keepOutside(i);
    }
  };

  /** Stops the rope sideways at ropes it does not cross here. */
  const keepBeside = (sides: readonly Place[][][], meets: readonly Meet[], free: Turn[]) => {
    const spacing = (travelled[last] as number) / last;
    strands.forEach((strand, s) => {
      const own = meets.filter((m) => m.strand === strand);
      const slack = free.filter((turn) => turn.first.strand === strand);
      for (let i = 1; i < last; i++) {
        for (const old of sides[s]?.[i] ?? []) {
          const point = read(points, i);
          const now = placeNear(strand, i, old.piece, point, part.normal(point));
          if (!now) continue;
          const side = old.away < 0 ? -1 : 1;
          const away = now.away * side;
          if (away >= strand.reach) continue;
          const k = now.piece + now.t;
          if (slack.some((turn) => isInside(turn, i, k))) continue;
          // Close to a crossing the rope is on its way over or under, so it needs no room.
          let nearest = Number.POSITIVE_INFINITY;
          for (const m of own) {
            const along = Math.abs(m.at - i);
            nearest = Math.min(nearest, strand.own ? Math.max(along, Math.abs(m.with - k)) : along);
          }
          const room = Math.min(Math.max((nearest * spacing) / strand.reach / 2 - 1, 0), 1);
          const missing = room * strand.reach - away;
          if (missing <= 0) continue;
          const across = { x: now.across.x * side, y: now.across.y * side, z: now.across.z * side };
          const passes = passageAt(strand, i, k, across);
          if (passes) {
            const { passage, isLater } = passes;
            const under = (passage.under && !passage.blocked) === isLater;
            // Without a crossing, the later part of a rope is drawn on top.
            // The place closest to crossing stands for the whole touch.
            const isCloser = away < (touches.get(passage)?.away ?? Number.POSITIVE_INFINITY);
            if (!passage.crossed && under && isCloser) {
              touches.set(passage, { strand, at: i, with: k, side, under, away });
            }
            continue;
          }
          const push = Math.min(missing, maxPush) * side;
          if (follows || (strand.own && holding.length > 0)) {
            // Only one of the two may be able to move, and has to go all the way then.
            const mine = isStill(i) ? 0 : 1;
            const theirs = strand.own && !(isStill(now.piece) && isStill(now.piece + 1)) ? 1 : 0;
            if (mine + theirs === 0) continue;
            const share = push / (mine + theirs);
            shift(i, now.across, share);
            if (theirs) shiftAt(k, now.across, -share);
          } else if (strand.own) {
            shift(i, now.across, push / 2);
            shift(now.piece, now.across, (-push / 2) * (1 - now.t));
            shift(now.piece + 1, now.across, (-push / 2) * now.t);
          } else if (giving.canMove(strand.points, now.piece)) {
            shift(i, now.across, push / 2);
            giving.push(strand.points, k, now.across, -push / 2, width / 2);
          } else {
            shift(i, now.across, push);
          }
        }
      }
    });
  };

  /** Keeps the two crossings of a hook side by side. */
  const keepApart = ({ first, second }: Turn) => {
    const { strand } = first;
    // The two crossings lie side by side.
    const a = pointOn(points, first.at);
    const b = pointOn(points, second.at);
    const apart = subtract(b, a);
    const size = length(apart);
    const room = strand.own ? KNOT_ROOM * loopWidth : width;
    if (size > 1e-9 && size < room) {
      const push = Math.min(room - size, MAX_PUSH) / 2 / size;
      shiftAt(first.at, apart, -push);
      shiftAt(second.at, apart, push);
    }
  };

  /** How far a hooked rope reaches around what it is hooked on. */
  const reachAround = ({ first, second }: Turn) => {
    const { strand } = first;
    const from = Math.ceil(first.at);
    const to = Math.floor(second.at);
    let furthest: { i: number; place: Place; away: number } | undefined;
    for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
      const point = read(points, i);
      const place = placeNear(strand, i, Math.floor(first.with), point, part.normal(point), second);
      if (!place) return undefined;
      const away = place.away * first.side;
      if (!furthest || away > furthest.away) furthest = { i, place, away };
    }
    return furthest;
  };

  /** Moves a section out of the way of the rope hooked on it. */
  const giveWay = (hook: Turn) => {
    const { strand, side } = hook.first;
    if (strand.own) return;
    // Pushing at one place of a bent rope moves the nearest place, so once is not enough.
    for (let n = 0; n < 3; n++) {
      const furthest = reachAround(hook);
      if (!furthest || furthest.away >= strand.reach) return;
      const { place, away } = furthest;
      const at = place.piece + place.t;
      giving.push(strand.points, at, place.across, (away - strand.reach) * side, width / 2);
    }
  };

  /** Keeps a hooked rope around what it is hooked on. */
  const keepHooked = (hook: Turn) => {
    const { first } = hook;
    const { strand } = first;
    const furthest = reachAround(hook);
    if (!furthest || furthest.away >= strand.reach) return;
    const { i, place } = furthest;
    const push = Math.min(strand.reach - furthest.away, 2 * MAX_PUSH) * first.side;
    const share = strand.own ? 0.5 : 1;
    // Pushing over about the width of the rope makes the turn round instead of pointed.
    for (let k = 1; k < last; k++) {
      const beside = Math.abs((travelled[k] as number) - (travelled[i] as number)) / width;
      if (beside < 1) shift(k, place.across, push * share * (1 - beside * beside));
    }
    if (strand.own) shiftAt(place.piece + place.t, place.across, -push / 2);
  };

  /** Keeps knots, fixed ends and the held end where they are, with the rope around them. */
  const keepClear = (meets: readonly Meet[]) => {
    type Knot = (typeof knots)[number];
    const inside = (knot: Knot, from: Float64Array, i: number) => {
      const away = subtract(read(from, i), knot.centre);
      const x = dot(away, knot.side);
      const roomX = knot.halfWidth - Math.abs(x);
      const roomY = knot.halfHeight - Math.abs(away.y);
      if (roomX <= 0 || roomY <= 0 || dot(away, knot.out) < -knot.halfWidth) return null;
      return { x, y: away.y, roomX, roomY };
    };
    /**
     * How a held rope passes the ropes of a knot. Over them, it also passes over the knot itself.
     * Under them, there is only room beside the knot.
     */
    const passesKnot = (knot: Knot, i: number, x: number): 'over' | 'under' | undefined => {
      if (!hand) return undefined;
      const rope = x < 0 ? knot.ropes[0] : knot.ropes.at(-1);
      const strand = strands.find((s) => s.rope === rope);
      if (!strand) return undefined;
      const { side } = knot;
      const way = x < 0 ? -1 : 1;
      const at = nearestPoint(strand.points, knot.centre);
      const out = { x: side.x * way, y: side.y * way, z: side.z * way };
      const passage = passageAt(strand, i, at, out)?.passage;
      if (!passage) return undefined;
      const isAtKnot = !passage.crossed && inside(knot, points, hand.index) !== null;
      if (passage.under && isAtKnot) passage.blocked = true;
      return passage.under && !passage.blocked ? 'under' : 'over';
    };
    for (const knot of knots) {
      const own = meets.filter((m) => knot.ropes.includes(m.strand.rope));
      /**
       * Rope on its way under the ropes of a knot stays beside the knot. Further from the crossing,
       * this only holds when no other part close by goes over them, and so may lie on the knot.
       */
      const isUnderHere = (i: number) => {
        const awayFrom = (m: Meet) => Math.abs(mix(travelled, m.at) - (travelled[i] as number));
        if (own.some((m) => m.under && Math.abs(m.at - i) < 3)) return true;
        const close = own.filter((m) => awayFrom(m) < knot.halfWidth + knot.halfHeight);
        return close.length > 0 && close.every((m) => m.under);
      };
      for (let i = 1; i < last; i++) {
        const depth = inside(knot, points, i);
        if (!depth) continue;
        const passes = passesKnot(knot, i, depth.x);
        const under = passes === 'under' || isUnderHere(i);
        // Rope that lies on the knot already can slide along on top of it.
        const onTop =
          inside(knot, before, i) ||
          inside(knot, before, i - 1) ||
          inside(knot, before, i + 1) ||
          passes === 'over';
        if (onTop && !under) continue;
        if (depth.roomX < depth.roomY) {
          shift(i, knot.side, (depth.x < 0 ? -1 : 1) * Math.min(depth.roomX, 2 * MAX_MOVE));
        } else {
          shift(i, UP, (depth.y < 0 ? -1 : 1) * Math.min(depth.roomY, 2 * MAX_MOVE));
        }
      }
    }
    const around = (post: Vec3, i: number) => {
      const away = subtract(read(points, i), post);
      const size = length(away);
      if (size >= width || size === 0) return;
      shift(i, away, Math.min(width - size, MAX_PUSH) / size);
    };
    const total = travelled[last] as number;
    for (let i = 1; i < last; i++) {
      for (const post of posts) around(post, i);
      if ((travelled[i] as number) > stretch) around(read(points, 0), i);
      if (total - (travelled[i] as number) > stretch) around(read(points, last), i);
    }
  };

  /**
   * Three ropes that each lie on the next cannot slide through each other. The small triangle
   * between them stays open.
   */
  const keepLocked = (corners: Triangle) => {
    const normal = part.normal(pointOn(points, corners[0].at));
    for (let n = 0; n < 3; n++) {
      const [tip, b, c] = [0, 1, 2].map((k) => corners[(n + k) % 3]) as [Meet, Meet, Meet];
      const at = pointOn(points, tip.at);
      const from = pointOn(points, b.at);
      const edge = subtract(pointOn(points, c.at), from);
      const inward = cross(normal, edge);
      const size = length(inward);
      if (size < 1e-9) continue;
      const height = dot(subtract(at, from), inward) / size;
      const missing = KNOT_ROOM * 0.85 * loopWidth - Math.abs(height);
      if (missing <= 0) continue;
      const push = (Math.min(missing, MAX_PUSH) * (height < 0 ? -1 : 1)) / size / 2;
      for (const [corner, way] of [
        [tip, push],
        [b, -push],
        [c, -push],
      ] as const) {
        shiftAt(corner.at, inward, way);
        if (corner.strand.own) shiftAt(corner.with, inward, way);
      }
    }
  };

  /**
   * Ropes lying almost along each other can cross back and forth where they cross once. Such new
   * pairs of crossings right beside a known one mean nothing, and are not followed. Both get the
   * order of the known one, for whoever looks them up later.
   */
  const findGrazing = (
    found: readonly Omit<Meet, 'under'>[],
    known: ReadonlyMap<Omit<Meet, 'under'>, boolean>,
  ) => {
    const grazing = new Map<Omit<Meet, 'under'>, boolean>();
    const beside = (now: Omit<Meet, 'under'>) =>
      [...known].find(([other]) => shiftBetween(now, other) < SAME)?.[1];
    for (const now of found) {
      if (known.has(now) || grazing.has(now)) continue;
      const partner = found.find(
        (other) =>
          other !== now &&
          !known.has(other) &&
          !grazing.has(other) &&
          other.side !== now.side &&
          shiftBetween(now, other) < SAME,
      );
      const under = partner && (beside(now) ?? beside(partner));
      if (partner && under !== undefined) grazing.set(now, under).set(partner, under);
    }
    return grazing;
  };

  /**
   * Follows each crossing into the next round. Returns those that vanished or changed places with
   * another, but may not.
   */
  const followMeets = (old: readonly Meet[], { locked, triangles }: Held) => {
    const found = findMeets();
    const pairs = found
      .flatMap((now) => old.map((was) => ({ now, was, away: shiftBetween(now, was) })))
      .filter(({ now, was, away }) => away < SHIFT && now.side === was.side)
      .sort((a, b) => a.away - b.away);
    const chosen = new Map<Omit<Meet, 'under'>, boolean>();
    const kept = new Map<Meet, Omit<Meet, 'under'>>();
    const stillThreaded = new Set<Omit<Meet, 'under'>>();
    for (const { now, was } of pairs) {
      if (chosen.has(now) || kept.has(was)) continue;
      chosen.set(now, was.under);
      kept.set(was, now);
      if (threaded.has(was)) stillThreaded.add(now);
    }
    // New crossings come in pairs, and both lie the same way as the rope around them.
    const fresh = new Map<Omit<Meet, 'under'>, boolean>();
    const grazing = findGrazing(found, chosen);
    for (const now of found) {
      if (chosen.has(now) || grazing.has(now)) continue;
      const partner = [...fresh.keys()].find(
        (other) => other.side !== now.side && shiftBetween(now, other) < SHIFT,
      );
      let nearest = 2 * SHIFT;
      let under = false;
      for (const was of partner ? [] : old) {
        const away = shiftBetween(now, was);
        if (away >= nearest) continue;
        nearest = away;
        under = was.under;
      }
      if (!partner && !now.strand.own && last - now.at < nearest) {
        under = touching.find((c) => c.rope === now.strand.rope)?.under ?? under;
      }
      fresh.set(now, partner ? (fresh.get(partner) as boolean) : under);
    }
    const known = found.filter((now) => !grazing.has(now));
    const meets = known.map(
      (now): Meet => ({ ...now, under: chosen.get(now) ?? fresh.get(now) ?? false }),
    );

    const lost: Meet[] = [];
    const turns = findTurns(old);
    const isTurn = (a: Meet, b: Meet) =>
      turns.some((t) => (t.first === a && t.second === b) || (t.first === b && t.second === a));
    const gone = old.filter((was) => !kept.has(was));
    const paired = new Map<Meet, Meet>();
    for (const was of gone) {
      if (paired.has(was)) continue;
      // Two crossings only cancel out side by side, where the rope slips off sideways. Those of
      // two different loops can vanish in the same round too, but each of them held something.
      const partner = gone.find(
        (other) =>
          other !== was &&
          !paired.has(other) &&
          !threaded.has(was) &&
          !threaded.has(other) &&
          (shiftBetween(was, other) < SHIFT || isTurn(was, other)) &&
          other.side !== was.side &&
          other.under === was.under,
      );
      if (partner) {
        paired.set(was, partner).set(partner, was);
        continue;
      }
      // A loop with nothing in it just disappears.
      const loop = was.strand.own ? was.at - was.with : Number.POSITIVE_INFINITY;
      const spacing = (travelled[last] as number) / last;
      const isInLoop = (at: number) => at > was.with && at < was.at;
      const holds = old.some(
        (m) => m !== was && (isInLoop(m.at) || (m.strand.own && isInLoop(m.with))),
      );
      if (loop * spacing < 1.5 * stretch && !holds && !locked.has(was)) continue;
      lost.push(was);
    }
    // One rope cannot get past the crossing of the other two in a locked triangle. That changes the
    // order of crossings on all three. On one alone, it only got past another crossing close by.
    for (const triangle of triangles) {
      const passed = sidesOf(triangle).filter(([a, b]) => {
        const order = placeOf(a) - placeOf(b);
        const [nowA, nowB] = [kept.get(a.meet), kept.get(b.meet)];
        if (nowA && nowB) {
          return order * (placeOf({ ...a, meet: nowA }) - placeOf({ ...b, meet: nowB })) < 0;
        }
        // Two crossings that cancel out would have to pass whatever lies between them.
        const [pairA, pairB] = [paired.get(a.meet), paired.get(b.meet)];
        return (
          (pairA && order * (placeOf({ ...a, meet: pairA }) - placeOf(b)) < 0) ||
          (pairB && order * (placeOf(a) - placeOf({ ...b, meet: pairB })) < 0)
        );
      });
      if (passed.length > 1) lost.push(...triangle);
    }
    return {
      meets,
      extra: [...grazing].map(([now, under]): Meet => ({ ...now, under, idle: true })),
      lost,
      threaded: new Set(meets.filter((_, i) => stillThreaded.has(known[i] as Meet))),
      fresh: meets.filter((_, i) => fresh.has(known[i] as Omit<Meet, 'under'>)),
    };
  };

  let total = measure();
  const start = total;
  /** The rope point, with fractions, at a place along the old path. */
  const pointAt = (place: number) => {
    const next = Math.max(
      1,
      along.findIndex((at) => at >= place),
    );
    const from = along[next - 1] as number;
    return next - 1 + (place - from) / ((along[next] as number) - from);
  };
  // Each crossing keeps its order, also against a knot, where a rope is drawn over what it is under.
  const stored = input.crossings;
  for (const { rope, at, with: other } of stored) {
    if (rope !== input.rope || other === undefined) continue;
    // Rope pushed off the surface a little is longer, so a small loop measures less when laid again.
    const [from, to] = [pointAt(other), pointAt(at)];
    const loop =
      (travelled[Math.floor(to)] as number) - (travelled[Math.floor(from) + 1] as number);
    if (loop > stretch * 0.8) smallest = Math.min(smallest, loop - ROUNDING);
  }
  findNear();
  // Ropes that the end touches without crossing them. It can still come to cross them.
  const touching = stored.filter(
    (c) => c.with === undefined && c.at >= (along[last] as number) - 1e-6,
  );
  /** The crossings at the start, apart from those that mean nothing. */
  const findStart = () => {
    const found = findMeets();
    const known = new Map<Omit<Meet, 'under'>, boolean>();
    for (const m of found) {
      const at = mix(along, m.at);
      const own = m.strand.own ? mix(along, m.with) : undefined;
      const isStored = stored.some(
        (c) =>
          !c.idle &&
          c.rope === m.strand.rope &&
          Math.abs(c.at - at) + (own === undefined ? 0 : Math.abs((c.with ?? own) - own)) < 1,
      );
      if (isStored) known.set(m, isUnder(stored, m.strand.rope, at, own));
    }
    const grazing = findGrazing(found, known);
    const meets = found
      .filter((m) => !grazing.has(m))
      .map((m): Meet => {
        const own = m.strand.own ? mix(along, m.with) : undefined;
        return { ...m, under: isUnder(stored, m.strand.rope, mix(along, m.at), own) };
      });
    return { meets, extra: [...grazing].map(([m, under]): Meet => ({ ...m, under, idle: true })) };
  };
  let { meets, extra } = findStart();

  /**
   * Crossings of a loop pulled through another one. Friction holds it there when tightening, but
   * a hand can pull it out again.
   */
  let threaded: ReadonlySet<Meet> = new Set();

  // Only a rope that got shorter is shown. That makes the amount enough to repeat the result.
  const isHook = ({ first, second }: Turn) => first.under !== second.under;
  /** The last place where the rope holds a section between two nodes. */
  const lastHook = (from: string, to: string) =>
    findTurns(meets)
      .filter(isHook)
      .filter(({ first, second }) =>
        others.some(
          (line) =>
            line.points === first.strand.points &&
            line.sections.some(
              (s) =>
                s.from === from &&
                s.to === to &&
                [first, second].every((m) => m.with >= s.first && m.with <= s.last),
            ),
        ),
      )
      .reduce((latest, { second }) => Math.max(latest, second.at), 0);
  const canGive = () =>
    giving.canGive(
      findTurns(meets)
        .filter((turn) => isHook(turn) && !turn.first.strand.own && turn.first.at > lastPinned)
        .map(({ first }) => ({ points: first.strand.points, at: first.with })),
    );
  const holdHooks = (hooks: readonly Turn[]) => {
    for (const { first, second } of hooks) {
      const line = others.find((l) => l.points === first.strand.points);
      if (line) giving.hold(line, [first.with, second.with]);
    }
  };
  const snapshot = () => ({
    points: points.slice(),
    meets: [...meets, ...extra],
    length: total,
    openings: giving.openings(lastHook),
    canGive: canGive(),
  });
  holdHooks(findTurns(meets).filter(isHook));
  let best = snapshot();
  let round = 0;
  let moved = 0;
  let othersMoved = 0;
  let checkedAt = 0;
  let checkedLength = total;
  let tight = count < 3;
  // A loop pulled through another one is held there by friction, and keeps its size.
  if (!input.keepPlaces) {
    const own = meets.filter((m) => m.strand.own);
    const loops = findThreaded(own, (4 * loopWidth * last) / total);
    threaded = new Set(loops.flatMap((loop) => loop.meets));
    for (const { from, to } of loops) {
      const edge = Math.min((1.5 * loopWidth * last) / total, (to - from) / 2 - 0.5);
      for (let i = Math.ceil(from + edge); i <= to - edge; i++) frozen[i] = 1;
    }
  }

  /** What holds the rope at the start of a round. */
  const findHolds = () => {
    const turns = findTurns(meets);
    const free = turns.filter(
      ({ first, second }) => first.under === second.under && !threaded.has(first),
    );
    const hooks = turns.filter(isHook);
    const triangles = findTriangles(meets, (4 * loopWidth * last) / total);
    const locked = new Set([
      ...hooks.flatMap((t) => [t.first, t.second]),
      ...triangles.flat(),
      ...threaded,
    ]);
    const sides = strands.map((strand) =>
      strand.near.map((list, i) => (list.length > 0 ? placesBeside(strand, i) : [])),
    );
    return { free, hooks, triangles, locked, sides };
  };

  const roundOff = () => {
    for (let n = 0; n < BENDS; n++) {
      const backwards = (round + n) % 2 === 0;
      keepRound(points, 0, last, radius, isLoose, MAX_PUSH, backwards);
      spreadEvenly(points, 0, last, isLoose, backwards);
    }
    for (let i = 1; i < last; i++) keepOutside(i);
  };

  /** Close to a crossing ropes do not stop each other, so the hand can pass one unnoticed. */
  const openAtHand = (meet: Meet, fresh: readonly Meet[]) => {
    const { strand } = meet;
    if (!hand || heldLoops.some((loop) => loop.first.strand === strand)) return undefined;
    const { index, ownAt, passages } = hand;
    const isAcross = (m: Meet) => m.strand === strand && m.side !== meet.side;
    if (!fresh.some((m) => isAcross(m) && m.at < index !== meet.at < index)) return undefined;
    const place = strand.own ? mix(ownAt, meet.with) : mix(strand.travelled, meet.with);
    // The hand may have touched it a little further along, before crossing it here.
    const touched = passages.list.find(
      (p) => !p.crossed && p.rope === strand.rope && Math.abs(p.at - place) < NEAR,
    );
    const passage = touched ?? passages.open(strand.rope, place);
    return passage && { passage, isLater: true };
  };

  /** Gives new crossings of a held rope the user's choice, and finds those not allowed. */
  const passFresh = ({ meets: found, lost, fresh }: ReturnType<typeof followMeets>) => {
    const groups = new Map<Passage, { meet: Meet; isLater: boolean }[]>();
    const wrong = [...lost];
    for (const meet of fresh) {
      const passes = passageAt(meet.strand, meet.at, meet.with) ?? openAtHand(meet, fresh);
      if (!passes) {
        wrong.push(meet);
        continue;
      }
      const { passage, isLater } = passes;
      groups.set(passage, [...(groups.get(passage) ?? []), { meet, isLater }]);
    }
    const changed = new Map<Meet, Meet>();
    const passed: Passage[] = [];
    for (const [passage, group] of groups) {
      // A loop goes across and comes back.
      const sides = group.reduce((sum, { meet }) => sum + meet.side, 0);
      if (sides !== 0) {
        wrong.push(...group.map(({ meet }) => meet));
        continue;
      }
      passed.push(passage);
      const touching = ({ strand, at }: Meet) =>
        !strand.own && touchesKnot(network, part, spec, pointOn(points, at));
      if (passage.under && group.some(({ meet }) => touching(meet))) passage.blocked = true;
      const goesUnder = passage.under && !passage.blocked;
      for (const { meet, isLater } of group) {
        changed.set(meet, { ...meet, under: goesUnder === isLater });
      }
    }
    return { meets: found.map((m) => changed.get(m) ?? m), wrong, passed };
  };

  /** Follows the crossings after a round. Returns false when they could not be kept. */
  const keepCrossings = (held: Held): boolean => {
    /**
     * A held rope crosses others only where it may. Tightening may push it across them, except in
     * a knot with a loop pulled through, which would get tangled.
     */
    const follow = () => {
      const next = followMeets(meets, held);
      return follows
        ? { ...next, ...passFresh(next) }
        : {
            ...next,
            wrong:
              threaded.size > 0
                ? [...next.lost, ...next.fresh.filter((m) => m.strand.own)]
                : next.lost,
          };
    };
    total = measure();
    let next = follow();
    for (let attempt = 0; next.wrong.length > 0 && attempt < 3; attempt++) {
      // Over and under never change. Rope that cannot keep them stays where it was.
      for (const m of next.wrong) {
        for (const at of m.strand.own ? [m.at, m.with] : [m.at]) {
          const reach = 3 * (attempt + 1);
          const from = Math.max(1, Math.floor(at) - reach);
          const to = Math.min(last - 1, Math.floor(at) + reach);
          points.set(before.subarray(from * 3, (to + 1) * 3), from * 3);
          frozen.fill(1, from, to + 1);
        }
        if (!m.strand.own && !follows) giving.undo(m.strand.points, m.with);
      }
      total = measure();
      next = follow();
    }
    if (next.wrong.length > 0) {
      points.set(before);
      total = measure();
      return false;
    }
    meets = next.meets;
    extra = next.extra;
    threaded = next.threaded;
    for (const m of 'passed' in next ? next.passed : []) m.crossed = true;
    return true;
  };

  /** Renews the list of close pairs when points have moved far enough. */
  const refreshNear = () => {
    let largest = 0;
    for (let i = 0; i < points.length; i++) {
      largest = Math.max(largest, Math.abs((points[i] as number) - (before[i] as number)));
    }
    moved += largest;
    if (!follows) othersMoved += giving.moved();
    if (moved + othersMoved > LIST_LASTS) {
      findNear();
      moved = 0;
      othersMoved = 0;
    }
  };

  /** Decides how much each point follows the held one, with a reach for each side of it. */
  const follow = (index: number, behind: number, ahead: number) => {
    const shares = new Float64Array(count);
    for (let i = 1; i < last; i++) {
      const away = (travelled[i] as number) - (travelled[index] as number);
      const part = away < 0 ? -away / behind : away / ahead;
      if (part < 1) shares[i] = (1 - part * part) * (1 - part * part);
    }
    follows = shares;
  };

  /**
   * How far the rope follows on each side of the hand. When the hand passes a rope the other way
   * than the held rope does close by, that crossing stays behind. Otherwise it would slide along
   * past the hand, and the rope would never be crossed as chosen.
   */
  const freeReach = (index: number, reach: number): [number, number] => {
    const free: [number, number] = [reach, reach];
    for (const { strand, at, with: other, under } of meets) {
      const way = at < index ? 0 : 1;
      const away = Math.abs(mix(travelled, at) - (travelled[index] as number));
      if (away >= free[way]) continue;
      const beside = placesBeside(strand, index)
        .filter((p) => Math.abs(p.away) < 1.5 * strand.reach)
        .sort((a, b) => Math.abs(a.piece - other) - Math.abs(b.piece - other))[0];
      if (!beside) continue;
      const side = beside.away < 0 ? -1 : 1;
      const { x, y, z } = beside.across;
      const towards = { x: x * side, y: y * side, z: z * side };
      const passage = passageAt(strand, index, beside.piece + beside.t, towards)?.passage;
      if (!passage || passage.crossed) continue;
      if ((passage.under && !passage.blocked) !== under) free[way] = Math.max(away * 0.8, 0.1);
    }
    return free;
  };

  const drag = (by: Hand): boolean => {
    const { index, target, reach } = by;
    round++;
    before.set(points);
    hand = by;
    touches = new Map();
    const { free, hooks, triangles, locked, sides } = findHolds();
    maxPush = DRAG_PUSH;
    follow(index, reach, reach);

    // The widest first, so that each finds the passage that was opened before the next one.
    const seen = new Set<Passage>();
    heldLoops = free
      .filter(({ first, second }) => first.at < index && second.at > index)
      .sort((a, b) => a.first.at - b.first.at)
      .map((turn) => {
        const { strand } = turn.first;
        const passage = by.passages.list.find(
          (p) => p.crossed && p.rope === strand.rope && !seen.has(p) && isNear(p, turn),
        );
        if (passage) seen.add(passage);
        return { ...turn, passage };
      });

    // The same way over the surface for every point, although it faces another way there.
    const held = read(points, index);
    const way = subtract(target, held);
    const directions = (point: Vec3) => {
      const out = part.normal(point);
      const right = cross(UP, out);
      return { right, up: cross(out, right) };
    };
    const own = directions(held);
    const [right, up] = [dot(way, own.right), dot(way, own.up)];
    handWay = (point) => {
      const there = directions(point);
      return {
        x: there.right.x * right + there.up.x * up,
        y: there.right.y * right + there.up.y * up,
        z: there.right.z * right + there.up.z * up,
      };
    };
    const [behind, ahead] = freeReach(index, reach);
    if (behind < reach || ahead < reach) follow(index, behind, ahead);
    const size = Math.sqrt(right * right + up * up);
    const step = size > DRAG_MOVE ? DRAG_MOVE / size : 1;
    for (let i = 1; i < last; i++) {
      const share = (follows?.[i] ?? 0) * step;
      if (share === 0) continue;
      const there = directions(read(points, i));
      shift(i, there.right, right * share);
      shift(i, there.up, up * share);
    }

    straighten(round, DRAG_STRAIGHTEN);
    keepBeside(sides, meets, free);
    keepClear(meets);
    for (const triangle of triangles) keepLocked(triangle);
    for (const hook of hooks) keepApart(hook);
    for (const hook of hooks) keepHooked(hook);
    roundOff();
    const kept = keepCrossings({ locked, triangles });
    if (kept) refreshNear();
    for (const passage of touches.keys()) if (passage.crossed) touches.delete(passage);
    follows = undefined;
    hand = undefined;
    maxPush = MAX_PUSH;
    return kept;
  };

  const work = () => {
    round++;
    before.set(points);
    const { free, hooks, triangles, locked, sides } = findHolds();
    holdHooks(hooks);

    straighten(round);
    giving.begin();
    keepBeside(sides, meets, free);
    keepClear(meets);
    for (const triangle of triangles) keepLocked(triangle);
    for (const hook of hooks) keepApart(hook);
    giving.finish(() => {
      for (const hook of hooks) giveWay(hook);
    });
    // Whatever could not give way far enough stops the rope. Around a loop pulled through, two
    // sides of it pull on the same turn, so that turn needs more push to stay open.
    for (let n = 0; n < (threaded.size > 0 ? THREADED_PUSHES : 1); n++) {
      for (const hook of hooks) keepHooked(hook);
    }
    roundOff();

    if (!keepCrossings({ locked, triangles })) {
      // The other ropes may have moved on, but only the best result so far is shown.
      tight = true;
      return;
    }
    refreshNear();
    // Smaller gains could not be told apart when repeating the step.
    if (total < best.length - 2 * ROUNDING) best = snapshot();
    if (round - checkedAt >= TIGHT_ROUNDS) {
      tight = checkedLength - best.length < TIGHT_GAIN;
      checkedAt = round;
      checkedLength = best.length;
    }
  };

  const asLoose = (own: Float64Array, found: readonly Meet[]) => {
    const places = Array.from({ length: count }, (_, i) => part.toSurface(read(own, i)));
    const end = input.route.path.at(-1) ?? input.route.start;
    return {
      route: { start: input.route.start, path: [...places.slice(1, -1), end] },
      crossings: [
        ...found.map(({ strand, at, with: other, under, idle }) => ({
          rope: strand.rope,
          at,
          ...(strand.own ? { with: other } : {}),
          under,
          ...(idle ? { idle } : {}),
        })),
        ...touching
          .filter((c) => !found.some((m) => m.strand.rope === c.rope && last - m.at < SHIFT))
          .map((c) => ({ ...c, at: last })),
      ],
    };
  };

  return {
    drag,
    current: () => asLoose(points, [...meets, ...extra, ...touches.values()]),
    isTouching: () =>
      findTurns(meets).some((turn) => {
        const { strand } = turn.first;
        if (!isHook(turn) || strand.own || turn.first.at <= lastPinned) return false;
        const furthest = reachAround(turn);
        return furthest !== undefined && furthest.away < strand.reach * TOUCHING;
      }),
    tightenTo(amount, maxRounds = Number.POSITIVE_INFINITY) {
      const enough = amount - ROUNDING;
      for (let n = 0; n < maxRounds && !tight && start - best.length < enough; n++) work();
      return {
        ...asLoose(best.points, best.meets),
        amount: start - best.length,
        tight,
        openings: best.openings,
        canGive: best.canGive,
        pins,
      };
    },
  };

  function placeNear(
    strand: Strand,
    i: number,
    piece: number,
    point: Vec3,
    normal: Vec3,
    until?: Meet,
  ): Place | undefined {
    // The nearest place moves little from round to round, so only its surroundings matter.
    const around = Math.ceil(4 / strand.scale);
    const from = Math.min(piece, until ? Math.floor(until.with) : piece) - around;
    const to = Math.max(piece, until ? Math.floor(until.with) : piece) + around;
    const end = strand.own ? i - 1 : strand.count - 1;
    let best: Place | undefined;
    for (let k = Math.max(from, 0); k <= to && k < end; k++) {
      const place = placeOn(strand.points, k, point, normal);
      if (place && (!best || Math.abs(place.away) < Math.abs(best.away))) best = place;
    }
    return best;
  }
}

const UP: Vec3 = { x: 0, y: 1, z: 0 };

/** Rounds of tightening while the end is dragged, for each picture. */
const PULL_ROUNDS = 400;

/** Whether dragging the end of a rope away pulls a section: it is hooked on one that can give. */
export function canPull(input: TightenInput): boolean {
  const tightener = createTightener(input);
  return tightener.isTouching() && tightener.tightenTo(0).canGive;
}

/**
 * Pulls on a rope whose end was dragged away, so that it does not get longer by `added`. Stops
 * when the sections it is hooked on are taut. From then on, more rope is laid instead.
 */
export function pullEnd(input: TightenInput, added: number): Tightened {
  const tightener = createTightener({ ...input, fromEnd: true });
  let result = tightener.tightenTo(0);
  for (let round = 0; round < PULL_ROUNDS; round++) {
    if (result.tight || !result.canGive || result.amount >= added) break;
    result = tightener.tightenTo(added, 1);
  }
  return result;
}

/** One point for each place of a route. */
function placesAsPoints(
  { start, path }: Route,
  part: ShapePart,
  lift: number,
  pins: readonly Pin[],
) {
  const places = [start, ...path];
  const points = new Float64Array(places.length * 3);
  places.forEach((place, i) => {
    const surface = part.toPoint(place);
    const normal = part.normal(surface);
    points[i * 3] = surface.x + normal.x * lift;
    points[i * 3 + 1] = surface.y + normal.y * lift;
    points[i * 3 + 2] = surface.z + normal.z * lift;
  });
  return { points, along: Float64Array.from(places, (_, i) => i), pins };
}

/**
 * Rope points for a route. Every place becomes one, and long pieces are divided. Places of a tight
 * knot lie close together, and leaving any out would cut its loops short and lose crossings.
 * Pinned rope is not divided, so that it stays exactly the same. `along` gives each point's place
 * on the old path.
 */
function dividePlaces(
  { start, path }: Route,
  part: ShapePart,
  lift: number,
  pins: readonly Pin[],
): { points: Float64Array; along: Float64Array; pins: readonly Pin[] } {
  const stops = [start, ...path];
  const points: number[] = [];
  const along: number[] = [];
  /** The point at each place. */
  const numbers: number[] = [];
  stops.forEach((stop, i) => {
    const from = stops[i - 1] ?? stop;
    const isPinned = pins.some((pin) => pin.from < i && pin.to >= i);
    const pieces = isPinned
      ? 1
      : Math.max(1, Math.round(distanceBetween(part, from, stop) / SPACING));
    for (let k = i === 0 ? pieces : 1; k <= pieces; k++) {
      const isPlace = k === pieces;
      const surface = part.toPoint(isPlace ? stop : between(from, stop, k / pieces));
      const normal = part.normal(surface);
      points.push(
        surface.x + normal.x * lift,
        surface.y + normal.y * lift,
        surface.z + normal.z * lift,
      );
      along.push(isPlace ? i : i - 1 + k / pieces);
    }
    numbers.push(along.length - 1);
  });
  return {
    points: Float64Array.from(points),
    along: Float64Array.from(along),
    pins: pins.map(({ from, to }) => ({
      from: numbers[from] as number,
      to: numbers[to] as number,
    })),
  };
}

function shiftBetween(a: Omit<Meet, 'under'>, b: Omit<Meet, 'under'>): number {
  if (a.strand !== b.strand) return Number.POSITIVE_INFINITY;
  return Math.abs(a.at - b.at) + Math.abs(a.with - b.with) * a.strand.scale;
}

function isInside({ first, second }: Turn, at: number, other: number): boolean {
  if (at < first.at - 1 || at > second.at + 1) return false;
  if (!first.strand.own) return true;
  const from = Math.min(first.with, second.with);
  const to = Math.max(first.with, second.with);
  return other >= from - 2 && other <= to + 2;
}

/** Finds where the rope crosses a strand and comes back, with no crossing of it in between. */
function findTurns(meets: readonly Meet[]): Turn[] {
  const turns: Turn[] = [];
  for (const first of meets) {
    let second: Meet | undefined;
    let nearest = Number.POSITIVE_INFINITY;
    for (const m of meets) {
      if (m.strand !== first.strand || m.at <= first.at) continue;
      // A strand that stays still is followed along the rope, so the next crossing decides.
      const size = m.at - first.at + (m.strand.own ? Math.abs(m.with - first.with) : 0);
      if (size >= nearest) continue;
      if (m.strand.own && (m.side === first.side || Math.max(m.with, first.with) >= first.at)) {
        continue;
      }
      nearest = size;
      second = m;
    }
    if (second && second.side !== first.side) turns.push({ first, second });
  }
  return turns;
}

/** A loop of the rope pulled through another loop of it. */
export interface Threaded<M> {
  /** The crossings with both sides of the other loop. */
  readonly meets: readonly M[];
  /** The first and last point beyond the far side. */
  readonly from: number;
  readonly to: number;
}

/**
 * Finds loops of a rope pulled through another loop of it: over one side of that loop and under
 * the other, or the other way round. In a tight knot, other crossings can come between those of
 * one side, so all within `size` points are compared. `own` are the rope's crossings with itself.
 */
export function findThreaded<M extends Pick<Meet, 'at' | 'with' | 'side' | 'under'>>(
  own: readonly M[],
  size: number,
): Threaded<M>[] {
  // Either the later or the earlier part of the rope can be the loop pulled through.
  return [true, false].flatMap((isLater) => {
    const sorted = own
      .map((meet) => ({
        meet,
        through: isLater ? meet.at : meet.with,
        across: isLater ? meet.with : meet.at,
      }))
      .sort((a, b) => a.across - b.across);
    // Both crossings with one side of the other loop lie close together there.
    const pairs = sorted.flatMap((b, i) =>
      sorted.slice(0, i).flatMap((a, k) => {
        const from = Math.min(a.through, b.through);
        const to = Math.max(a.through, b.through);
        const apart = b.across - a.across;
        const isLoop =
          (k === i - 1 || apart < size) &&
          a.meet.under === b.meet.under &&
          a.meet.side !== b.meet.side &&
          to - from > apart;
        return isLoop ? [{ meets: [a.meet, b.meet], under: a.meet.under, from, to }] : [];
      }),
    );
    return pairs.flatMap((outer) =>
      pairs
        .filter((p) => p.from > outer.from && p.to < outer.to && p.under !== outer.under)
        .map(({ meets, from, to }) => ({ meets: [...outer.meets, ...meets], from, to })),
    );
  });
}

function isWithin(n: number, a: number, b: number): boolean {
  return n >= Math.min(a, b) - 1 && n <= Math.max(a, b) + 1;
}

/** Points on the flat map of the surface: across and up in turn. */
export function mapPoints(points: Float64Array, part: ShapePart): Float64Array {
  const map = new Float64Array((points.length / 3) * 2);
  for (let i = 0; i < points.length / 3; i++) {
    const { across, up } = part.toMap(read(points, i));
    map[i * 2] = across;
    map[i * 2 + 1] = up;
  }
  return map;
}

/** Which side of a piece of line a point is on, on the map: positive is left. */
export function sideOf(
  line: Float64Array,
  piece: number,
  points: Float64Array,
  index: number,
): number {
  const x = line[piece * 2] as number;
  const y = line[piece * 2 + 1] as number;
  // The shorter way round.
  const around = (across: number) => across - x - Math.round(across - x);
  const dx = around(line[piece * 2 + 2] as number);
  const dy = (line[piece * 2 + 3] as number) - y;
  return dx * ((points[index * 2 + 1] as number) - y) - dy * around(points[index * 2] as number);
}

type Triangle = readonly [Meet, Meet, Meet];

/** Crossings that a round may not undo. */
interface Held {
  readonly locked: ReadonlySet<Meet>;
  readonly triangles: readonly Triangle[];
}

/** A crossing as seen along one of its two ropes. */
interface Corner {
  readonly meet: Meet;
  readonly along: 'at' | 'with';
}

const placeOf = ({ meet, along }: Pick<Corner, 'along'> & { meet: Omit<Meet, 'under'> }) =>
  meet[along];

/** The two crossings on each rope of a triangle from `findTriangles`. */
function sidesOf([self, early, late]: Triangle): (readonly [Corner, Corner])[] {
  // With another rope, or with a third pass of the rope itself.
  const isOwn = early.strand.own;
  return [
    [
      { meet: self, along: 'with' },
      { meet: early, along: isOwn ? 'with' : 'at' },
    ],
    [
      { meet: self, along: 'at' },
      { meet: late, along: isOwn ? 'with' : 'at' },
    ],
    [
      { meet: early, along: isOwn ? 'at' : 'with' },
      { meet: late, along: isOwn ? 'at' : 'with' },
    ],
  ];
}

/** Finds small triangles of three ropes that each lie on the next one, going around. */
function findTriangles(meets: readonly Meet[], size: number): Triangle[] {
  const found: Triangle[] = [];
  const own = meets.filter((m) => m.strand.own);
  const close = (a: number, b: number) => Math.abs(a - b) < size;
  for (const self of own) {
    // The rope crosses itself, and both passes cross the same other rope.
    for (const early of meets) {
      if (early.strand.own || !close(early.at, self.with)) continue;
      for (const late of meets) {
        if (late.strand !== early.strand || late === early || !close(late.at, self.at)) continue;
        // The later pass is on top unless `under` says otherwise.
        if (early.under !== late.under && self.under === early.under) {
          found.push([self, early, late]);
        }
      }
    }
    // Three passes of the rope itself: the first with the second, and both with the third.
    for (const a of own) {
      if (a === self || !close(a.with, self.with) || a.at <= self.at) continue;
      for (const b of own) {
        if (b === a || b === self || !close(b.with, self.at) || !close(b.at, a.at)) continue;
        if (self.under === b.under && self.under !== a.under) found.push([self, a, b]);
      }
    }
  }
  return found;
}

function placeOn(points: Float64Array, piece: number, point: Vec3, normal: Vec3): Place | null {
  const start = read(points, piece);
  const along = subtract(read(points, piece + 1), start);
  const across = cross(normal, along);
  const size = length(across);
  if (size < 1e-9) return null;
  const from = subtract(point, start);
  const t = Math.min(Math.max(dot(from, along) / dot(along, along), 0), 1);
  const away = subtract(from, { x: along.x * t, y: along.y * t, z: along.z * t });
  const up = dot(away, normal);
  const flat = length({
    x: away.x - normal.x * up,
    y: away.y - normal.y * up,
    z: away.z - normal.z * up,
  });
  return {
    piece,
    t,
    away: dot(away, across) < 0 ? -flat : flat,
    across: { x: across.x / size, y: across.y / size, z: across.z / size },
  };
}

function pointOn(points: Float64Array, at: number): Vec3 {
  const i = Math.floor(at);
  const a = read(points, i);
  const b = read(points, Math.min(i + 1, points.length / 3 - 1));
  const t = at - i;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

function lengthsBefore(points: Float64Array): Float64Array {
  const lengths = new Float64Array(points.length / 3);
  for (let i = 1; i < lengths.length; i++) {
    lengths[i] = (lengths[i - 1] as number) + pathLength(points, i - 1, i);
  }
  return lengths;
}

function nearestPoint(points: Float64Array, to: Vec3): number {
  let best = 0;
  let nearest = Number.POSITIVE_INFINITY;
  for (let i = 0; i < points.length / 3; i++) {
    const away = length(subtract(read(points, i), to));
    if (away >= nearest) continue;
    nearest = away;
    best = i;
  }
  return best;
}

function mix(values: ArrayLike<number>, at: number): number {
  const i = Math.floor(at);
  const from = values[i] as number;
  return from + ((values[i + 1] ?? from) - from) * (at - i);
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function read(points: Float64Array, index: number): Vec3 {
  const i = index * 3;
  return { x: points[i] as number, y: points[i + 1] as number, z: points[i + 2] as number };
}
