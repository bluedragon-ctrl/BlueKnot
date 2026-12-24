/**
 * Moves a part of a loose rope by hand, as strands in space.
 *
 * Only rope close to the hand is free. It is carried along, and `ropes3d.ts` keeps its strands apart
 * and its bends round. Everything else stays where it is. Where the free rope meets another one
 * sideways, the user's choice says whether it rises over it or slips under it.
 */
import type { SurfacePosition, Vec3 } from '../model/geometry.ts';
import type { InSpace, Network, Opening, Pin, Section } from '../model/network.ts';
import { type Crossing, type Passing, type RopeSpec, ropeWidth } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { cross, length, subtract } from '../shapes/vector.ts';
import { knotStrands } from './inspect.ts';
import { layRopes, type RopeLine } from './layRopes.ts';
import { meetings, middle } from './lift3d.ts';
import { createPassages, type Meeting, type Passage, type Passages } from './passing.ts';
import { DEFAULTS, lengthOf, type Order, Ropes, resample, type StrandInput } from './ropes3d.ts';
import { distanceBetween, type Route, routeLength } from './route.ts';
import { stackRopes, touchesKnot } from './stackRopes.ts';
import { strandLines } from './strands.ts';

/** Rope beside the held place follows up to this far along it, plus some widths of the rope. */
const REACH = 6;
const REACH_WIDTHS = 1;
/** How far the hand goes in one round, in thicknesses. More could jump over another rope. */
const SPEED = 0.5;
/** Before a rope that stops it, the hand tries this many smaller steps, each half as long. */
const CLOSER = 3;
/** Rounds for the rope to come to rest once the hand is there. */
const REST = 40;
/** Rope that a hand carries is held more firmly, or it would pull itself straight at once. */
const OPTIONS = { margin: 1, calm: 0.4, hold: 2, bend: 0.9 };
/** Points are added when the free rope got this much longer. */
const LONGER = 1.25;
/** The way of the hand is measured in this many pieces, as it goes around the object. */
const PIECES = 32;
/** Rope is only picked up after the hand came back this far, in centimetres... */
const BACK = 1;
/** ...and where it was straight: no longer than this many times the distance between its ends. */
const STRAIGHT = 1.2;
/** One rope lies on another, and not beside it, when its direction from there is this steep. */
const STACKED = 0.55;
/** Nearer than this, compared to touching, two strands are on their way through each other. */
const MERGED = 0.5;
/** A choice still counts when the hand crosses a rope this far beside it, in centimetres. */
const SAME_PLACE = 8;
/** With a rope this much higher, in thicknesses, another one fits under it. */
const FITS = 0.8;
/** A rope this much higher, in thicknesses, is on top. */
const HIGHER = 0.5;
/** The hand lies on another rope when it is this near to its middle sideways, compared to touching. */
const NEAR = 2.5;
/** A crossing slides along another rope by no more than this many of its points in one round. */
const ALONG = 2;
/** Slack beside the hand that is taken out, in widths of the rope. */
const KINK = 0.4;
/** The shortest loop of rope, in widths. The middle of the rope goes round at least half of one. */
const LOOP = 3;
/** Rounding, so that other browsers get the same rope. */
const rounded = (v: number) => Math.round(v * 1e9) / 1e9;

export interface MoveInput {
  readonly network: Network;
  readonly part: ShapePart;
  readonly rope: string;
  /** The other ropes, before those on top are raised. */
  readonly others: readonly RopeLine[];
}

export interface Moved {
  readonly route: Route;
  readonly crossings: readonly Crossing[];
  readonly openings: readonly Opening[];
  /** Pins move along with the rope they are on. */
  readonly pins: readonly Pin[];
  readonly space: InSpace;
  /** The held place, counted along the path as in `Crossing`. */
  readonly place: number;
  /** No more rope to take from the end. */
  readonly taut: boolean;
  /** Another rope is in the way. */
  readonly stopped: boolean;
  /** What it met on the way. With these, the same move gives the same result again. */
  readonly passing: readonly Passing[];
  /** The part of them that it crosses now. */
  readonly crossed: readonly Passing[];
  /** It should go under a rope, but a knot is in the way. */
  readonly blocked: boolean;
}

/** Another rope, or the part of the own one that stays. */
interface Other {
  readonly rope: string | undefined;
  readonly input: StrandInput;
  /** Centimetres along the rope for each point. */
  readonly passed: Float64Array;
  /** Only for a knot: the nearest place of the ropes it holds, for each point. */
  readonly holds?: readonly { readonly rope: string; readonly at: number }[];
}

/** Takes a loose rope `at` centimetres along it, and returns what moves it from there. */
export function takePart(
  { network, part, rope, others }: MoveInput,
  at: number,
): (target: SurfacePosition, passing: readonly Passing[], meeting: Meeting) => Moved {
  const spec = network.ropes.get(rope) as RopeSpec;
  const { thickness } = spec;
  const section = network.sections.find((s) => s.rope === rope && s.route) as Section;
  const lines = stackRopes(
    network,
    part,
    layRopes(network, part).map((l) => others.find((o) => o.rope === l.rope) ?? l),
  );
  const own = lines.find((l) => l.rope === rope) as RopeLine;
  const along = own.along as Float64Array;
  const first = own.sections.at(-1)?.first ?? 0;
  const last = along.length - 1;
  const old = strandLines(own, spec, part).map(flatten);
  const passed = travelled(own.points);

  // Whole places, so that the path beside the free rope stays the same.
  const places: number[] = [];
  for (let i = first; i <= last; i++) if (Number.isInteger(along[i])) places.push(i);
  const nodeOf = new Map(places.map((i) => [along[i] as number, i]));
  const start = network.nodes.get(section.from)?.at as SurfacePosition;
  const end = network.nodes.get(section.to)?.at as SurfacePosition;
  const route: Route = { start, path: [...(section.route ?? []), end] };
  const pointOf = (place: number) => {
    const i = along.findIndex((a, k) => k >= first && a >= place);
    return i < 0 ? last : i;
  };
  const held = heldPoint(part, route, at, along, first, last);
  const reach = REACH + REACH_WIDTHS * ropeWidth(spec);
  /** A crossing stays the same one as long as it is no further along the free rope than this. */
  const sameCrossing = 3 * ropeWidth(spec);
  /** How the free rope crossed here, seen from a place this far along it: 1 over, -1 under, 0 not. */
  const sideAt = (marks: Float64Array, i: number, away: number, spot: number) => {
    const size = marks.length / 4;
    const over = marks[i] as number;
    const under = marks[i + size] as number;
    const isOver = over >= 0 && away < over + sameCrossing;
    const isUnder = under >= 0 && away < under + sameCrossing;
    if (isOver && isUnder) {
      // Crossings keep their order along the free rope, so further than both is the further one.
      if (away >= Math.max(over, under)) return over >= under ? 1 : -1;
      const slid = (n: number) => Math.abs(spot - (marks[i + n * size] as number));
      return Math.abs(away - over) + slid(2) <= Math.abs(away - under) + slid(3) ? 1 : -1;
    }
    return isOver ? 1 : isUnder ? -1 : 0;
  };
  /** Whether the hand comes back along the rope before it, and after it. */
  const picksUp = [false, false];
  /** Whether the hand now crosses a rope the other way than the rope before it did, and after it. */
  const turned = [false, false];
  /** Both ends of the free rope. */
  let from = first;
  let to = last;
  const taken = read(own.points, held);
  /** Points of the line at both ends of each locked stretch. */
  const locked = (section.pins ?? [])
    .filter((pin) => pin.lock)
    .map((pin) => [pointOf(pin.from), pointOf(pin.to)] as const);
  /** The free rope ends where a locked knot begins. */
  const lockBefore = Math.max(first, ...locked.map(([, end]) => end).filter((i) => i <= held));
  const lockAfter = Math.min(last, ...locked.map(([begin]) => begin).filter((i) => i >= held));
  const isLocked = locked.some(([begin, end]) => begin <= held && held <= end);
  /** Rope that the hand comes back along is free as well, so that it is picked up, not folded. */
  const freeUntil = (
    way: 1 | -1,
    path: readonly Vec3[],
    ahead: readonly number[],
    others: readonly number[],
    beside: number,
  ): number => {
    const target = path.at(-1) as Vec3;
    const distance = length(subtract(taken, target));
    let turn = held;
    let nearest = distance - BACK;
    for (let i = held + way; i > lockBefore && i < lockAfter; i += way) {
      const size = Math.abs((passed[i] as number) - (passed[held] as number));
      if (size > STRAIGHT * distance + reach) break;
      const point = read(own.points, i);
      // Both sides of a loop that was pulled out lie along the way back. Other loops do not.
      if (!path.some((p) => length(subtract(point, p)) < beside)) break;
      const away = length(subtract(point, target));
      if (away >= nearest || size > STRAIGHT * length(subtract(point, taken))) continue;
      nearest = away;
      turn = i;
    }
    // It only comes back along rope that it ends up beside.
    if (nearest > 1.5 * beside) turn = held;
    // Rope in front of the hand stays, as the hand comes to cross it. The free rope ends before.
    const go = subtract(path[Math.min(path.length - 1, PIECES)] as Vec3, path[0] as Vec3);
    const clear = ropeWidth(spec) + Math.min(distance, reach);
    const limits = ahead.filter((i) => (i - turn) * way > 0);
    if (turn === held) {
      limits.push(...others.filter((i) => (i - held) * way > 0));
      for (let i = held + way; i > first && i < last; i += way) {
        const p = subtract(read(own.points, i), taken);
        const inFront = (p.x * go.x + p.y * go.y + p.z * go.z) / (length(go) || 1);
        if (inFront > clear) {
          // Unless the hand gets right there, and pushes that rope on.
          if (length(subtract(read(own.points, i), target)) > reach / 2) limits.push(i);
          break;
        }
      }
    }
    const limit = way < 0 ? Math.max(first, ...limits) : Math.min(last, ...limits);
    const size = Math.abs((passed[limit] as number) - (passed[turn] as number));
    const isCut = limits.length > 0 && size - ropeWidth(spec) < reach;
    const most = isCut ? Math.max(size - 1.5 * ropeWidth(spec), 0) : reach;
    // The hand needs some free rope on each side.
    // The hand would push rope together that ends too close to where it goes.
    const isFar = (i: number) =>
      (i - held) * way > 0 &&
      ((passed[i] as number) - (passed[turn] as number)) * way >= most &&
      (isCut || length(subtract(read(own.points, i), target)) > reach / 2);
    const end = way < 0 ? (places.findLast(isFar) ?? first) : (places.find(isFar) ?? last);
    picksUp[way < 0 ? 0 : 1] = turn !== held;
    if (!isCut || end === held) return end;
    // Whole places can be further apart than that.
    const isBefore = (i: number) => (i - turn) * way > 0 && (limit - i) * way > 0;
    const inside = places.filter((i) => isBefore(i) && !((i - end) * way > 0));
    return (way < 0 ? inside[0] : inside.at(-1)) ?? end;
  };

  const steady: Other[] = lines
    .filter((l) => l.rope !== rope)
    .flatMap((line) => {
      const other = network.ropes.get(line.rope) as RopeSpec;
      const size = travelled(line.points);
      return strandLines(line, other, part).map(
        (s, k): Other => ({
          rope: line.rope,
          passed: size,
          input: {
            name: `${line.rope}${k}`,
            points: flatten(s),
            thickness: other.thickness,
            fixed: true,
          },
        }),
      );
    });
  knotStrands(network, part).forEach((knot, k) => {
    const points = flatten(knot.points);
    const input = { name: `knot${k}`, points, thickness: knot.thickness, fixed: true };
    // The choice for a rope counts for the knots that hold it as well.
    const holds = Array.from({ length: points.length / 3 }, (_, i) => {
      const p = read(points, i);
      let nearest = { rope: '', at: 0, away: Number.POSITIVE_INFINITY };
      for (const line of lines) {
        if (line.rope === rope) continue;
        const size = travelled(line.points);
        for (let j = 0; j < size.length; j++) {
          const away = length(subtract(read(line.points, j), p));
          if (away < nearest.away) nearest = { rope: line.rope, at: size[j] as number, away };
        }
      }
      return nearest;
    });
    steady.push({ rope: undefined, passed: travelled(points), input, holds });
  });

  /** Crossings the rope has already: its own point there, and the place along the other rope. */
  const existing = (section.crossings ?? []).flatMap((c) => {
    const pointAt = (place: number) => {
      let i = first;
      while (i < last && (along[i] as number) < place) i++;
      return i;
    };
    const mine = pointAt(c.at);
    if (c.with !== undefined) {
      const theirs = pointAt(c.with);
      return [
        { rope, mine, at: passed[theirs] as number, under: c.under },
        { rope, mine: theirs, at: passed[mine] as number, under: !c.under },
      ];
    }
    const line = lines.find((l) => l.rope === c.rope);
    if (!line) return [];
    const size = travelled(line.points);
    const p = read(own.points, mine);
    let nearest = 0;
    let least = Number.POSITIVE_INFINITY;
    for (let i = 0; i < size.length; i++) {
      const away = length(subtract(read(line.points, i), p));
      if (away < least) [nearest, least] = [i, away];
    }
    return [{ rope: c.rope, mine, at: size[nearest] as number, under: c.under }];
  });

  const origin = part.toSurface(read(own.points, held));
  const usedBefore = routeLength(part, route);
  let freeBefore = 0;
  let crossedBefore: readonly [Marks, Marks];
  /** The same, with places that these crossings slid to. */
  let crossedNow: readonly [Marks, Marks];
  const crossedFrom = new Map<string, readonly [Marks, Marks]>();

  /**
   * What the rope meets on the way decides how much of it is free, and is only known afterwards. So
   * it goes again with all that is known then, which is also how a stored move is repeated.
   */
  return (target, known, meeting) => {
    const first = moveTo(target, known, meeting);
    if (isSamePassing(first.passing, known)) return first;
    const again = moveTo(target, first.passing, 'stop');
    return { ...again, passing: first.passing };
  };

  function moveTo(target: SurfacePosition, known: readonly Passing[], meeting: Meeting): Moved {
    const stops = wayOf(part, origin, target, SPEED * thickness);
    if (stops.length === 0 || isLocked) return unmoved(known);
    const line = Float64Array.from(stops.flatMap((p) => [p.x, p.y, p.z]));
    const ahead = meetings(line, own.points, part, false)
      .map((m) => Math.round(m.with))
      .filter((i) => Math.abs((passed[i] as number) - (passed[held] as number)) > ropeWidth(spec));
    // Each rope in the way of the hand has its own choice, also where two are close together.
    const inTheWay = [
      ...ahead.map((i) => ({ rope, at: passed[i] as number })),
      ...lines
        .filter((l) => l.rope !== rope)
        .flatMap((l) => {
          const size = travelled(l.points);
          return meetings(line, l.points, part, false).map((m) => ({
            rope: l.rope,
            at: size[Math.round(m.with)] as number,
          }));
        }),
    ];
    const choices = matched(known, inTheWay, meeting);
    // A crossing with the same rope the other way round stays, or both would run into each other.
    const others = existing
      .filter((c) =>
        choices.some(
          (p) =>
            p.rope === c.rope &&
            p.under !== c.under &&
            Math.abs(p.at - c.at) < SAME_PLACE + 1.5 * ropeWidth(spec),
        ),
      )
      .map((c) => c.mine);
    const choose = (beside: number) => {
      from = Math.max(lockBefore, freeUntil(-1, stops, ahead, others, beside));
      to = Math.min(lockAfter, freeUntil(1, stops, ahead, others, beside));
    };
    choose(reach);
    // With rope on one side only, the hand has to move along it.
    if (picksUp[0] !== picksUp[1]) choose(0.6 + 0.75 * ropeWidth(spec));
    // Coming back takes crossings out again, so there they keep their order.
    turned[0] = !picksUp[0] && others.some((i) => i < held);
    turned[1] = !picksUp[1] && others.some((i) => i > held);
    freeBefore = lengthOf(own.points, from, to - from + 1);
    const key = `${from} ${to}`;
    crossedBefore =
      crossedFrom.get(key) ??
      crossedPoints(part, old, [from, held, to], steady, passed, thickness, ropeWidth(spec));
    crossedFrom.set(key, crossedBefore);
    let passages = createPassages(choices, meeting);
    for (const p of choices) passages.open(p.rope, p.at);
    // What it meets decides how other places are passed, so it starts again with all of them.
    for (let tries = 0; tries < 4; tries++) {
      const count = passages.list.length;
      const result = move(target, passages);
      if (passages.list.length === count) return finish(result, passages);
      const met = asPassing(passages);
      passages = createPassages(met, meeting);
      for (const p of met) passages.open(p.rope, p.at);
    }
    return finish(move(target, passages), passages);
  }

  function unmoved(passing: readonly Passing[]): Moved {
    return {
      route,
      crossings: section.crossings ?? [],
      openings: network.openings ?? [],
      pins: section.pins ?? [],
      space: section.space ?? [],
      place: along[held] as number,
      taut: false,
      stopped: false,
      passing,
      crossed: [],
      blocked: false,
    };
  }

  /** Carries the free rope to the target. */
  function move(target: SurfacePosition, passages: Passages) {
    const stops = wayOf(part, origin, target, SPEED * thickness);
    crossedNow = [copied(crossedBefore[0]), copied(crossedBefore[1])];
    let free = laidOut(
      old.map((l) => cut(l, from, held)),
      old.map((l) => cut(l, held, to)),
      passages,
    );
    let stopped = false;
    let taut = false;
    let blocked = false;
    let hasMoved = false;
    for (let i = 1; i < stops.length; i++) {
      const next = free.goTo(stops[i] as Vec3);
      blocked ||= next.blocked;
      if (!next.isFree) {
        stopped = true;
        // As close as it gets, in ever smaller steps.
        let [near, far] = [stops[i - 1] as Vec3, stops[i] as Vec3];
        for (let n = 0; n < CLOSER; n++) {
          const middle = {
            x: (near.x + far.x) / 2,
            y: (near.y + far.y) / 2,
            z: (near.z + far.z) / 2,
          };
          if (free.goTo(middle).isFree) {
            near = middle;
            hasMoved = true;
          } else far = middle;
        }
        break;
      }
      hasMoved = true;
      const shorter = pickedUp(free.sides(), free.crosses);
      if (shorter) free = laidOut(...shorter, passages);
      free.round();
      const now = free.length();
      if (usedBefore + now - freeBefore > spec.length - 2 * SPEED * thickness) {
        taut = true;
        break;
      }
      if (now > LONGER * free.laid) free = laidOut(...free.sides(), passages);
    }
    for (let i = 0; i < Math.min(REST, 4 * Math.max(0, stops.length - 1)); i++) free.round();
    return { sides: free.sides(), stopped, taut, blocked, hasMoved };
  }

  /**
   * Takes out the rope that the hand has come back along, so that the rest goes straight to it. Slack
   * right beside the hand goes as well, before it folds.
   * Returns nothing when there is no such rope.
   */
  function pickedUp(
    sides: readonly [Float64Array[], Float64Array[]],
    crosses: (point: Vec3) => boolean,
  ): [Float64Array[], Float64Array[]] | undefined {
    let isShorter = false;
    const result = sides.map((side, n) => {
      const line = middle(side);
      const last = line.length / 3 - 1;
      const [end, way] = n === 0 ? [last, -1] : [0, 1];
      const hand = read(line, end);
      let rope = 0;
      let cutAt = end;
      let most = 0;
      let isClear = true;
      for (let i = end + way; i >= 0 && i <= last; i += way) {
        rope += lengthOf(line, Math.min(i, i - way), 2);
        const straight = length(subtract(read(line, i), hand));
        const isBack = picksUp[n] && straight >= reach / 2 && rope - straight > BACK;
        isClear &&= !crosses(read(line, i));
        const isKink =
          isClear &&
          rope <= reach &&
          straight >= ropeWidth(spec) &&
          rope - straight > KINK * ropeWidth(spec);
        if (!picksUp[n] && rope > reach) break;
        if ((!isBack && !isKink) || rope - straight <= most) continue;
        most = rope - straight;
        cutAt = i;
      }
      if (cutAt === end) return side;
      isShorter = true;
      return side.map((s) => {
        const [near, far] = [read(s, end), read(s, cutAt)];
        const pieces = 8;
        const straight: number[] = [];
        for (let k = 1; k < pieces; k++) {
          const t = k / pieces;
          const from = n === 0 ? far : near;
          const to = n === 0 ? near : far;
          const p = {
            x: from.x + (to.x - from.x) * t,
            y: from.y + (to.y - from.y) * t,
            z: from.z + (to.z - from.z) * t,
          };
          // Straight through the object, so back out to its surface.
          const out = Math.max(0, thickness / 2 - part.distance(p));
          const normal = part.normal(p);
          straight.push(p.x + normal.x * out, p.y + normal.y * out, p.z + normal.z * out);
        }
        return n === 0
          ? Float64Array.from([...cut(s, 0, cutAt), ...straight, ...cut(s, end, end)])
          : Float64Array.from([...cut(s, 0, 0), ...straight, ...cut(s, cutAt, last)]);
      });
    });
    return isShorter ? (result as [Float64Array[], Float64Array[]]) : undefined;
  }

  /** The free rope with evenly spaced points, among all that stays. */
  function laidOut(
    before: readonly Float64Array[],
    after: readonly Float64Array[],
    passages: Passages,
  ) {
    const apart = DEFAULTS.spacing * thickness;
    const even = (sides: readonly Float64Array[]) => {
      const longest = Math.max(...sides.map((s) => lengthOf(s, 0, s.length / 3)));
      const pieces = Math.max(4, Math.ceil(longest / apart));
      return sides.map((s) => resample(s, pieces));
    };
    const [one, two] = [even(before), even(after)];
    const [n1, n2] = [one, two].map((s) => (s[0] as Float64Array).length / 3 - 1) as [
      number,
      number,
    ];
    const strands = old.map((line, k): StrandInput => {
      const points = Float64Array.from([
        ...cut(line, 0, from),
        ...(one[k] as Float64Array).slice(3),
        ...(two[k] as Float64Array).slice(3),
        ...cut(line, to, last).slice(3),
      ]);
      const stays = new Uint8Array(points.length / 3).fill(1);
      stays.fill(0, from + 1, from + n1);
      stays.fill(0, from + n1 + 1, from + n1 + n2);
      const partner = old.length === 2 ? { partner: `${rope}${1 - k}` } : {};
      return { name: `${rope}${k}`, points, thickness, stays, ...partner };
    });
    const count = (strands[0] as StrandInput).points.length / 3;
    const red = count * strands.length;
    const hand = from + n1;
    const until = hand + n2;
    const ropes = new Ropes([...strands, ...steady.map((o) => o.input)], part, OPTIONS);
    ropes.keepsPoints = true;
    /** The old number of a point of the own rope that stays. */
    const oldNumber = (i: number) => (i <= from ? i : i - until + to);
    const isFree = (i: number) => i < red && i % count >= from && i % count < until;
    const owners = new Int32Array(ropes.size);
    ropes.strands.forEach((s, k) => {
      owners.fill(k, s.first, s.first + s.count);
    });
    const close = Math.ceil((4 * ropeWidth(spec)) / apart);
    /** Centimetres along its line for a point of the others. */
    const spotOf = (j: number) => {
      const k = owners[j] as number;
      return steady[k - strands.length]?.passed[j - (ropes.strands[k]?.first ?? 0)] ?? 0;
    };
    /** The rope that a point of the others belongs to, and how far along it that is. */
    const placeOf = (j: number): [string, number] => {
      const k = owners[j] as number;
      const other = steady[k - strands.length] as Other;
      const i = j - (ropes.strands[k]?.first ?? 0);
      const held = other.holds?.[i];
      return held ? [held.rope, held.at] : [other.rope as string, other.passed[i] as number];
    };
    /** Which way the free rope passes a point of what stays, seen from place `mine`. */
    const wayPast = (j: number): Meeting => {
      if (j < red) return choice(passages, rope, passed[oldNumber(j % count)] as number);
      const other = steady[(owners[j] as number) - strands.length] as Other;
      const i = j - (ropes.strands[owners[j] as number]?.first ?? 0);
      const held = other.holds?.[i];
      if (!held) return choice(passages, other.rope as string, other.passed[i] as number);
      // Nothing fits under a knot.
      return choice(passages, held.rope, held.at) === 'stop' ? 'stop' : 'over';
    };
    /** The marks for the strand of a point that stays, and its number there. */
    const marksOf = (j: number, mine: number): [Float64Array, number] => {
      const marks = crossedNow[mine % count <= hand ? 0 : 1];
      if (j < red) return [marks.own, oldNumber(j % count)];
      const k = owners[j] as number;
      return [marks.others[k - strands.length] as Float64Array, j - (ropes.strands[k]?.first ?? 0)];
    };
    /** Centimetres from a point of the free rope to where it begins, on its side of the hand. */
    let spacingBefore = 0;
    let spacingAfter = 0;
    const measureSides = () => {
      spacingBefore = lengthOf(ropes.z, from, n1 + 1) / n1;
      spacingAfter = lengthOf(ropes.z, hand, n2 + 1) / n2;
    };
    measureSides();
    const fromEnd = (mine: number) => {
      const i = mine % count;
      return i <= hand ? (i - from) * spacingBefore : (until - i) * spacingAfter;
    };
    const wasCrossed = (j: number, mine: number): number => {
      const [marks, i] = marksOf(j, mine);
      const spot = j < red ? (passed[i] as number) : spotOf(j);
      const side = sideAt(marks, i, fromEnd(mine), spot);
      if (side === 0 || !turned[mine % count <= hand ? 0 : 1]) return side;
      const found =
        j < red ? passages.find(rope, passed[i] as number) : passages.find(...placeOf(j));
      return found && found.under !== side < 0 ? 0 : side;
    };
    const markCrossed = (j: number, mine: number, side: number) => {
      const [marks, i] = marksOf(j, mine);
      const size = marks.length / 4;
      const by = side > 0 ? 0 : size;
      const at = marks[i + by] as number;
      for (let n = Math.max(0, i - ALONG); n <= i + ALONG && n < size; n++) {
        if (at <= (marks[n + by] as number)) continue;
        marks[n + by] = at;
        marks[n + by + 2 * size] = marks[i + by + 2 * size] as number;
      }
    };
    const orderWith = (): Order => (i, j, up, apartBy) => {
      const isMine = isFree(i);
      // Two free pieces are the rope in the hand itself.
      if (isMine === isFree(j)) return 'apart';
      const [mine, theirs] = isMine ? [i, j] : [j, i];
      if (theirs < red && Math.abs((mine % count) - (theirs % count)) < close) return 'apart';
      const isStacked = Math.abs(up) > STACKED && apartBy > MERGED;
      const was = isStacked || apartBy <= MERGED ? wasCrossed(theirs, mine) : 0;
      if (was !== 0) {
        // A crossing keeps its order as it slides along the other rope.
        markCrossed(theirs, mine, was);
        if (isStacked && (isMine ? up : -up) * was > 0) return 'apart';
        if (was < 0) return 'pass';
        return isMine ? 'over' : 'under';
      }
      const way = wayPast(theirs);
      if (way === 'stop') return 'apart';
      // Its own crossing counts before a choice made for another one near it.
      const before = wasCrossed(theirs, mine);
      if (before !== 0) return before < 0 ? 'pass' : isMine ? 'over' : 'under';
      // Rope underneath stays on the surface. What it passes is raised afterwards.
      if (way === 'under') return 'pass';
      return isMine ? 'over' : 'under';
    };

    ropes.order = orderWith();

    const handAt = (by: number) => {
      const sum = { x: 0, y: 0, z: 0 };
      for (let k = 0; k < strands.length; k++) add(sum, read(ropes.z, k * count + hand + by), 1);
      const share = 1 / strands.length;
      return { x: sum.x * share, y: sum.y * share, z: sum.z * share };
    };
    /** Sideways along the surface at the hand, seen from the start of the rope. */
    const sideways = (normal: Vec3) => {
      const by = Math.min(3, n1, n2);
      const side = cross(normal, subtract(handAt(by), handAt(-by)));
      const size = 1 / (length(side) || 1);
      return { x: side.x * size, y: side.y * size, z: side.z * size };
    };
    // Tight strands may lie the other way round than usual.
    let isTurned = false;
    if (strands.length === 2) {
      const side = sideways(part.normal(handAt(0)));
      const way = subtract(read(ropes.z, count + hand), read(ropes.z, hand));
      isTurned = side.x * way.x + side.y * way.y + side.z * way.z < 0;
    }

    /** How the rope right beside the hand crosses the rope of a point: 1 over, -1 under, 0 not. */
    const crossedAtHand = (j: number) => {
      for (const [mine, size] of [
        [hand, spacingBefore * n1],
        [hand + 1, spacingAfter * n2],
      ] as const) {
        const side = wasCrossed(j, mine);
        const [marks, i] = marksOf(j, mine);
        const at = marks[side > 0 ? i : i + marks.length / 4] as number;
        if (side !== 0 && size - at < ropeWidth(spec)) return side;
      }
      return 0;
    };
    /** What lies under the hand at a place, and whether it is in the way. */
    const under = (p: Vec3, now: Vec3) => {
      let height = thickness / 2;
      let isStopped = false;
      let isBlocked = false;
      const n = part.normal(p);
      const { z } = ropes;
      for (let j = 0; j < ropes.size; j++) {
        const dy = p.y - (z[j * 3 + 1] as number);
        if (Math.abs(dy) > 2 * thickness) continue;
        if (isFree(j) || (j < red && Math.abs((j % count) - hand) < close)) continue;
        const dx = p.x - (z[j * 3] as number);
        const dz = p.z - (z[j * 3 + 2] as number);
        const touching = (thickness + (ropes.strands[owners[j] as number]?.thickness ?? 0)) / 2;
        const up = dx * n.x + dy * n.y + dz * n.z;
        const beside = dx * dx + dy * dy + dz * dz - up * up;
        if (beside >= touching * touching || Math.abs(up) > 4 * touching) continue;
        const ox = now.x - (z[j * 3] as number);
        const oy = now.y - (z[j * 3 + 1] as number);
        const oz = now.z - (z[j * 3 + 2] as number);
        const ou = ox * n.x + oy * n.y + oz * n.z;
        // Rope that lies on another one, or under it, stays there.
        const choice = wayPast(j);
        const isNear = ox * ox + oy * oy + oz * oz - ou * ou < (NEAR * touching) ** 2;
        const isStacked =
          isNear &&
          (choice === 'stop' || wasCrossed(j, hand) !== 0) &&
          Math.abs(ou) > STACKED * touching;
        // Right beside its own crossing with a rope, the hand goes the same way as that.
        const sideOfCrossing = isNear && choice === 'stop' ? crossedAtHand(j) : 0;
        const way = isStacked
          ? ou > 0
            ? 'over'
            : 'under'
          : sideOfCrossing !== 0
            ? sideOfCrossing > 0
              ? 'over'
              : 'under'
            : choice;
        if (way === 'stop') {
          // Rope that touches already may still move away.
          if (beside < ox * ox + oy * oy + oz * oz - ou * ou - 1e-9) isStopped = true;
        } else if (way === 'over') {
          const top = part.distance(read(z, j)) + Math.sqrt(touching * touching - beside);
          height = Math.max(height, top);
          if (j >= red && steady[(owners[j] as number) - strands.length]?.rope === undefined) {
            isBlocked = true;
          }
        }
      }
      return { height, isStopped, isBlocked };
    };

    return {
      /** Length of the free rope when its points were laid out. */
      laid: Math.max(lengthOf(ropes.z, from, until - from + 1), 4 * apart),
      length: () => {
        let total = 0;
        for (let k = 0; k < strands.length; k++) {
          total += lengthOf(ropes.z, k * count + from, until - from + 1) / strands.length;
        }
        return total;
      },
      round: () => ropes.round(MERGED * thickness),
      /** Whether rope that stays lies above or below a point. */
      crosses: (p: Vec3) => {
        const n = part.normal(p);
        const { z } = ropes;
        for (let j = 0; j < ropes.size; j++) {
          const dy = p.y - (z[j * 3 + 1] as number);
          if (Math.abs(dy) > 2 * thickness || isFree(j)) continue;
          if (j < red && Math.abs((j % count) - hand) < close + Math.max(n1, n2)) continue;
          const dx = p.x - (z[j * 3] as number);
          const dz = p.z - (z[j * 3 + 2] as number);
          const up = dx * n.x + dy * n.y + dz * n.z;
          if (dx * dx + dy * dy + dz * dz - up * up < thickness * thickness) return true;
        }
        return false;
      },
      sides: (): [Float64Array[], Float64Array[]] => [
        strands.map((_, k) => cut(ropes.points(k), from, hand)),
        strands.map((_, k) => cut(ropes.points(k), hand, until)),
      ],
      /** Puts the hand somewhere, with the free rope behind it. */
      goTo(stop: Vec3): { isFree: boolean; blocked: boolean } {
        const side = sideways(part.normal(stop));
        const spots = strands.map((_, k) => {
          const by = (k - (strands.length - 1) / 2) * thickness * (isTurned ? -1 : 1);
          return { x: stop.x + side.x * by, y: stop.y + side.y * by, z: stop.z + side.z * by };
        });
        const found = spots.map((p, k) => under(p, read(ropes.z, k * count + hand)));
        const blocked = passages.meeting === 'under' && found.some((f) => f.isBlocked);
        if (found.some((f) => f.isStopped)) return { isFree: false, blocked };
        const height = Math.max(...found.map((f) => f.height));
        const before = handAt(0);
        spots.forEach((p, k) => {
          const n = part.normal(p);
          const by = height - part.distance(p);
          ropes.put(k * count + hand, p.x + n.x * by, p.y + n.y * by, p.z + n.z * by);
        });
        const go = subtract(handAt(0), before);
        measureSides();
        const sizes = [spacingBefore * n1, spacingAfter * n2];
        for (let i = from + 1; i < until; i++) {
          if (i === hand) continue;
          const t = i < hand ? (i - from) / n1 : (until - i) / n2;
          // Only the rope next to the hand follows it back. The rest is picked up.
          const size = picksUp[i < hand ? 0 : 1]
            ? Math.max(1, (sizes[i < hand ? 0 : 1] as number) / reach)
            : 1;
          const near = Math.max(0, 1 - (1 - t) * size);
          const by = near * near * (3 - 2 * near);
          for (let k = 0; k < strands.length; k++) {
            const p = read(ropes.z, k * count + i);
            const n = part.normal(p);
            // Along the surface only, as contacts decide about height.
            const out = go.x * n.x + go.y * n.y + go.z * n.z;
            const way = { x: go.x - n.x * out, y: go.y - n.y * out, z: go.z - n.z * out };
            ropes.put(k * count + i, p.x + way.x * by, p.y + way.y * by, p.z + way.z * by);
          }
        }
        return { isFree: true, blocked };
      },
    };
  }

  /** The rope as a path on the surface again. */
  function finish(result: ReturnType<typeof move>, passages: Passages): Moved {
    if (!result.hasMoved) {
      return { ...unmoved(asPassing(passages)), stopped: result.stopped, blocked: result.blocked };
    }
    const [before, after] = result.sides;
    const strands = before.map((s, k) =>
      Float64Array.from([...s, ...(after[k] as Float64Array).slice(3)]),
    );
    const centre = middle(strands);
    const count = centre.length / 3;
    const hand = (before[0] as Float64Array).length / 3 - 1;
    const [begin, stop] = [along[from] as number, along[to] as number];
    const added = count - 1 - (stop - begin);
    const path = [
      ...route.path.slice(0, begin),
      ...Array.from({ length: count - 2 }, (_, i) => part.toSurface(read(centre, i + 1))),
      ...route.path.slice(stop - 1),
    ];
    const size = (a: number, b: number) => (passed[b] as number) - (passed[a] as number);
    /** The new number of an old place. */
    const renumber = (place: number) => {
      if (place <= begin) return place;
      if (place >= stop) return place + added;
      const low = nodeOf.get(Math.floor(place)) as number;
      const high = nodeOf.get(Math.ceil(place)) as number;
      const spot =
        (passed[low] as number) +
        size(low, high) * (place - Math.floor(place)) -
        (passed[from] as number);
      const sizeBefore = size(from, held);
      return spot <= sizeBefore
        ? begin + (hand * spot) / (sizeBefore || 1)
        : begin + hand + ((count - 1 - hand) * (spot - sizeBefore)) / (size(held, to) || 1);
    };
    const isInside = (place: number | undefined) =>
      place !== undefined && place > begin && place < stop;

    const kept = (section.crossings ?? [])
      .filter((c) => !isInside(c.at) && !isInside(c.with))
      .map((c) => ({
        ...c,
        at: renumber(c.at),
        ...(c.with === undefined ? {} : { with: renumber(c.with) }),
      }));
    const met: {
      rope: string;
      at: number;
      with?: number;
      side: boolean | Passage;
      higher: number;
    }[] = [];
    const found: Crossing[] = [];
    const crossed = new Set<Passage>();
    /** Kept from going under by a knot. Both sides of a loop go over then, or it would be hooked. */
    const lifted = new Set<string>();
    const isUnder = (side: boolean | Passage) =>
      typeof side === 'boolean' ? side : side.under && !lifted.has(side.rope);
    /** Free places that go under something newly. It is raised later, so they do not count as known. */
    const below: number[] = [];
    const lengthOfBefore = lengthOf(centre, 0, hand + 1);
    const lengthOfAfter = lengthOf(centre, hand, count - hand);
    const keeps = (
      marks: (side: Marks) => Float64Array | undefined,
      i: number,
      mine: number,
      spot: number,
    ) => {
      const isBefore = mine <= hand;
      const found = marks(crossedNow[isBefore ? 0 : 1]);
      const away = isBefore
        ? (lengthOfBefore * mine) / hand
        : (lengthOfAfter * (count - 1 - mine)) / (count - 1 - hand);
      return found ? sideAt(found, i, away, spot) : 0;
    };
    const sideOf = (
      other: string,
      place: number,
      higher: number,
      was: number,
      isBefore: boolean,
      point: Vec3,
    ): boolean | Passage => {
      const passage = passages.find(other, place);
      const isClear = Math.abs(higher) > HIGHER * thickness;
      const isNew = turned[isBefore ? 0 : 1] && passage && passage.under !== was < 0;
      if (passage && (isNew || !(isClear && was * higher > 0))) {
        // A knot can keep it from going under.
        if (passage.under && other !== rope && touchesKnot(network, part, spec, point)) {
          lifted.add(other);
        }
        crossed.add(passage);
        return passage;
      }
      return (was || higher) < 0;
    };
    for (const line of lines) {
      if (line.rope === rope) continue;
      const total = travelled(line.points);
      const k = steady.findIndex((o) => o.rope === line.rope);
      for (const m of meetings(centre, line.points, part, false)) {
        const i = Math.floor(m.with);
        const spot =
          (total[i] as number) + ((total[i + 1] as number) - (total[i] as number)) * (m.with - i);
        const side = sideOf(
          line.rope,
          spot,
          m.higher,
          keeps((side) => side.others[k], i, m.at, spot),
          m.at <= hand,
          read(line.points, i),
        );
        met.push({ rope: line.rope, at: m.at, side, higher: m.higher });
      }
    }
    for (const [a, b] of [
      [first, from],
      [to, last],
    ] as const) {
      if (b - a < 1) continue;
      for (const m of meetings(centre, cut(own.points, a, b), part, false)) {
        const i = a + Math.floor(m.with);
        const t = m.with - Math.floor(m.with);
        const place = (along[i] as number) + ((along[i + 1] as number) - (along[i] as number)) * t;
        // Where both meet they are the same rope, going on.
        if (
          (b === from && place > begin - 0.5 && m.at < 1) ||
          (a === to && place < stop + 0.5 && m.at > count - 2)
        )
          continue;
        const side = sideOf(
          rope,
          (passed[i] as number) + size(i, i + 1) * t,
          m.higher,
          keeps((side) => side.own, i, m.at, passed[i] as number),
          m.at <= hand,
          read(own.points, i),
        );
        met.push({ rope, at: m.at, with: renumber(place), side, higher: m.higher });
      }
    }
    for (const { rope: other, at: mine, with: theirs, side, higher } of met) {
      const under = isUnder(side);
      const at = begin + mine;
      if (under && higher > -FITS * thickness) below.push(mine);
      if (theirs === undefined) found.push({ rope: other, at, under });
      else if (at > theirs) found.push({ rope, at, with: theirs, under });
      else found.push({ rope, at: theirs, with: at, under: !under });
    }
    for (const m of meetings(centre, centre, part, true)) {
      // A bend this tight is a kink at the hand, not a loop.
      const loop = lengthOf(
        centre,
        Math.round(Math.min(m.at, m.with)),
        Math.round(Math.abs(m.with - m.at)) + 1,
      );
      if (loop < LOOP * ropeWidth(spec)) continue;
      found.push({ rope, at: begin + m.at, with: begin + m.with, under: m.higher < 0 });
    }
    const wide = 2 * (ropeWidth(spec) / thickness);
    const oldSpace = section.space ?? [];
    const space = [
      ...Array.from({ length: begin + 1 }, (_, i) => oldSpace[i]),
      ...Array.from({ length: count - 2 }, (_, i) =>
        below.some((b) => Math.abs(b - i - 1) < wide)
          ? undefined
          : strands.map((s) => read(s, i + 1)),
      ),
      ...Array.from({ length: route.path.length + 1 - stop }, (_, i) => oldSpace[stop + i]),
    ];
    const passing = asPassing(passages);
    return {
      route: { start, path },
      crossings: [...kept, ...found].sort((a, b) => a.at - b.at),
      openings: (network.openings ?? []).map((o) => ({ ...o, until: renumber(o.until) })),
      pins: (section.pins ?? []).map((p) => ({ ...p, from: renumber(p.from), to: renumber(p.to) })),
      space,
      place: begin + hand,
      taut: result.taut,
      stopped: result.stopped,
      passing,
      crossed: passing.filter((_, i) => crossed.has(passages.list[i] as Passage)),
      blocked: result.blocked || lifted.size > 0,
    };
  }
}

const isSamePassing = (a: readonly Passing[], b: readonly Passing[]) =>
  JSON.stringify(a) === JSON.stringify(b);

const asPassing = ({ list }: Passages): Passing[] =>
  list.map(({ rope, at, under }) => ({ rope, at, under }));

/**
 * The choice for each rope in the way of the hand: the nearest known one, or the current one. Known
 * ones that are left belong to places that only the rope beside the hand reached.
 */
function matched(
  known: readonly Passing[],
  inTheWay: readonly Pick<Passing, 'rope' | 'at'>[],
  meeting: Meeting,
): Passing[] {
  const pairs = known.flatMap((k) =>
    inTheWay
      .filter((w) => w.rope === k.rope && Math.abs(w.at - k.at) < SAME_PLACE)
      .map((w) => ({ k, w, away: Math.abs(w.at - k.at) })),
  );
  const found = new Map<Pick<Passing, 'rope' | 'at'>, Passing>();
  const used = new Set<Passing>();
  for (const { k, w } of pairs.sort((a, b) => a.away - b.away)) {
    if (used.has(k) || found.has(w)) continue;
    used.add(k);
    found.set(w, { ...k, at: w.at });
  }
  const under = meeting === 'under';
  const own = inTheWay.flatMap((w) => {
    const choice = found.get(w) ?? (meeting === 'stop' ? undefined : { ...w, under });
    return choice ? [choice] : [];
  });
  return [...own, ...known.filter((k) => !used.has(k))];
}

function choice(passages: Passages, rope: string, at: number): Meeting {
  const passage = passages.find(rope, at) ?? passages.open(rope, at);
  if (!passage) return 'stop';
  return passage.under ? 'under' : 'over';
}

/** The point of the line nearest to `at` centimetres along the path. Both ends stay. */
function heldPoint(
  part: ShapePart,
  { start, path }: Route,
  at: number,
  along: Float64Array,
  first: number,
  last: number,
): number {
  let left = at;
  let place = path.length;
  for (let i = 0; i < path.length; i++) {
    const piece = distanceBetween(part, path[i - 1] ?? start, path[i] as SurfacePosition);
    if (left <= piece) {
      place = i + left / (piece || 1);
      break;
    }
    left -= piece;
  }
  let held = first + 1;
  for (let i = first + 1; i < last; i++) {
    if (Math.abs((along[i] as number) - place) < Math.abs((along[held] as number) - place))
      held = i;
  }
  return held;
}

/** Points on the straight way over the surface. */
function wayOf(part: ShapePart, from: SurfacePosition, to: SurfacePosition, step: number): Vec3[] {
  const turn = to.u - from.u - Math.round(to.u - from.u);
  const at = (t: number) =>
    part.toPoint({ part: from.part, u: from.u + turn * t, v: from.v + (to.v - from.v) * t });
  let total = 0;
  for (let i = 0; i < PIECES; i++) {
    total += length(subtract(at((i + 1) / PIECES), at(i / PIECES)));
  }
  const steps = total < step / 100 ? 0 : Math.ceil(total / step);
  if (steps === 0) return [];
  return Array.from({ length: steps + 1 }, (_, i) => {
    const { x, y, z } = at(i / steps);
    return { x: rounded(x), y: rounded(y), z: rounded(z) };
  });
}

/**
 * Where the free rope lies on or under what stays, on one side of the hand. For each point of what
 * stays, the furthest such place in centimetres from where the free rope begins, or -1. A hook goes
 * over a rope and back under it, so both ways have their own places: first over, then under. After
 * these come the places along the other rope where these crossings began, as they can slide.
 */
interface Marks {
  readonly own: Float64Array;
  readonly others: readonly Float64Array[];
}

const copied = ({ own, others }: Marks): Marks => ({
  own: own.slice(),
  others: others.map((marks) => marks.slice()),
});

/** Finds crossings that the free rope has already. There, ropes keep their order. */
function crossedPoints(
  part: ShapePart,
  own: readonly Float64Array[],
  [from, held, to]: readonly [number, number, number],
  steady: readonly Other[],
  along: Float64Array,
  thickness: number,
  width: number,
): readonly [Marks, Marks] {
  const count = (own[0] as Float64Array).length / 3;
  const none = (size: number) => new Float64Array(4 * size).fill(-1);
  const side = (): Marks => ({
    own: none(count),
    others: steady.map((o) => none(o.input.points.length / 3)),
  });
  const sides = [side(), side()] as const;
  const apart = travelled(own[0] as Float64Array);
  for (const line of own) {
    for (let i = from; i <= to; i++) {
      const p = read(line, i);
      const n = part.normal(p);
      const { own: inOwn, others } = sides[i <= held ? 0 : 1];
      const place = Math.abs((apart[i] as number) - (apart[i <= held ? from : to] as number));
      const mark = (marks: Float64Array, j: number, side: number, spot: number) => {
        const size = marks.length / 4;
        const m = side > 0 ? j : j + size;
        if (side === 0 || place <= (marks[m] as number)) return;
        marks[m] = place;
        marks[m + 2 * size] = spot;
      };
      const look = (points: ArrayLike<number>, j: number, size: number) => {
        const dy = p.y - (points[j * 3 + 1] as number);
        const reach = 1.5 * Math.max(size, thickness);
        if (Math.abs(dy) > reach) return 0;
        const dx = p.x - (points[j * 3] as number);
        const dz = p.z - (points[j * 3 + 2] as number);
        const up = dx * n.x + dy * n.y + dz * n.z;
        const isCrossed =
          Math.abs(up) > HIGHER * thickness &&
          dx * dx + dy * dy + dz * dz - up * up < reach * reach;
        return isCrossed ? Math.sign(up) : 0;
      };
      steady.forEach(({ input, passed }, k) => {
        const marks = others[k] as Float64Array;
        for (let j = 0; j < marks.length / 4; j++) {
          mark(marks, j, look(input.points, j, input.thickness), passed[j] as number);
        }
      });
      for (const mine of own) {
        for (let j = 0; j < count; j++) {
          if (j >= from && j <= to) continue;
          if (Math.abs((apart[i] as number) - (apart[j] as number)) < 4 * width) continue;
          mark(inOwn, j, look(mine, j, thickness), along[j] as number);
        }
      }
    }
  }
  return sides;
}

/** Centimetres of a line before each of its points. */
function travelled(points: ArrayLike<number>): Float64Array {
  const out = new Float64Array(points.length / 3);
  for (let i = 1; i < out.length; i++) {
    out[i] = (out[i - 1] as number) + lengthOf(points, i - 1, 2);
  }
  return out;
}

const cut = (line: Float64Array, a: number, b: number) => line.slice(a * 3, (b + 1) * 3);
const flatten = (points: readonly Vec3[]) =>
  Float64Array.from(points.flatMap(({ x, y, z }) => [rounded(x), rounded(y), rounded(z)]));

function add(sum: { x: number; y: number; z: number }, p: Vec3, by: number) {
  sum.x += p.x * by;
  sum.y += p.y * by;
  sum.z += p.z * by;
}

function read(z: ArrayLike<number>, i: number): Vec3 {
  return { x: z[i * 3] as number, y: z[i * 3 + 1] as number, z: z[i * 3 + 2] as number };
}
