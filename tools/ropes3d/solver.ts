/**
 * An experiment: ropes as real strands in space. See `docs/ROPES3D.md`.
 *
 * Each strand is a chain of points with a thickness. Strands pull themselves as short as they can.
 * They push each other and the object away, and cannot bend too sharply. Over and under are not
 * stored anywhere: a strand lies on another because it cannot get through.
 *
 * It uses no random numbers, no clock, and no angle functions, as the rules for solvers say.
 */
import type { ShapePart } from '../../src/shapes/shape.ts';

export interface StrandInput {
  readonly name: string;
  /** x, y, z of each point in turn. */
  readonly points: ArrayLike<number>;
  readonly thickness: number;
  /** It stays where it is, and others stop at it. */
  readonly fixed?: boolean;
  /** Strands it never pushes, by name, such as the knot that holds it. */
  readonly ignores?: ReadonlySet<string>;
  /** It gives way, pulling only a little, until it is stretched to this length, in centimetres. */
  readonly limit?: number;
  /**
   * Where it goes while red rope grows from thin to full: its thickness then, and its points. Of a
   * strand that is free, only both ends are led there.
   */
  readonly growsTo?: Pick<StrandInput, 'points' | 'thickness'>;
}

export interface Options {
  /** Distance between points, in thicknesses. */
  readonly spacing: number;
  /** Smallest radius of the centre line, in thicknesses. */
  readonly bend: number;
  /** How stiff the rope is against bending, compared to its pull. */
  readonly stiffness: number;
  /** How strongly free rope holds on to where it is in each round. Less is faster. */
  readonly hold: number;
  /** The same where strands touch, at most. More is steadier. */
  readonly grip: number;
  /** The least where strands touch. Each point finds its own between both. */
  readonly loosest: number;
  /** Rope runs along itself in every so many rounds. */
  readonly slides: number;
  /** How often contacts are gone through in each round. */
  readonly passes: number;
  /** How far rope that touches something may go in one round, in thicknesses. */
  readonly calm: number;
  /** How much of the push of contacts carries over to the next round. */
  readonly memory: number;
}

export const DEFAULTS: Options = {
  spacing: 0.7,
  bend: 0.75,
  stiffness: 1,
  hold: 0.1,
  grip: 30,
  loosest: 0.3,
  slides: 3,
  passes: 6,
  calm: 0.1,
  memory: 0.9,
};

interface Strand {
  readonly name: string;
  thickness: number;
  readonly fullThickness: number;
  readonly goal: ArrayLike<number> | undefined;
  readonly ignores?: ReadonlySet<string>;
  readonly limit: number | undefined;
  readonly fixed: boolean;
  first: number;
  count: number;
}

/** Free rope between two points that stay: the ends of a strand, a held place or a locked knot. */
interface Stretch {
  readonly first: number;
  readonly count: number;
  readonly strand: Strand;
  /** Rope between locked places. Nothing pulls it, so it rests unless something pushes it. */
  readonly rests: boolean;
  /** The most rope it can have, where that is limited. */
  readonly limit: number | undefined;
  /** How strongly it pulls. A strand that is being tightened pulls with 1. */
  pull: number;
  /** Solves the pull of the whole stretch in one go. */
  readonly factor: Factor;
}

/** Rope this close along a strand, in thicknesses, belongs to the same bend. */
export const SAME_BEND = 1.5;
/** The largest part of the way to the nearest strand that a point may go in one round. */
const SAFE = 0.45;
/** How quickly the grip of a point changes. */
const FASTER = 0.95;
const SLOWER = 1.6;
/** Rounds in which thin rope grows to its full thickness. */
const GROWING = 100;
/** Pairs this much further apart than touching are watched, in thicknesses. */
const MARGIN = 0.5;
/** Pairs nearer than this can push each other in the same round, compared to touching. */
const CLOSE = 1.25;
/** How strongly a strand with limited length pulls at least and at most, and how quickly it changes. */
const LEAST_PULL = 0.3;
const MOST_PULL = 20;
const PULL_CHANGE = 2;
/** Rope between two touching places of a knot is locked with them if it is shorter, in thicknesses. */
const LOCK_GAP = 4;
/** Own rope belongs to a knot when it touches rope this much further along, in thicknesses. */
const KNOT_REACH = 4;

export class Ropes {
  readonly strands: Strand[] = [];
  private stretches: Stretch[] = [];
  /** Where the points are. */
  z: Float64Array;
  /** How far contacts push each point, which carries over from round to round. */
  private push: Float64Array;
  private wish: Float64Array;
  /** Distance from each point to the centre line of the nearest strand that it could hit. */
  private room: Float64Array;
  /** How strongly each point holds on to its place, and how much it was touched lately. */
  private holds: Float64Array;
  private touched: Float64Array;
  private grips: Float64Array;
  /** Where each point went in the last round. */
  private went: Float64Array;
  private strandOf: Int32Array;
  private free: Uint8Array;
  /** Points that a hand holds, or that belong to a locked knot. */
  private stays: Uint8Array;
  /** Points that lately touched rope from elsewhere in the same knot. */
  private knotted: Uint8Array;
  private total = 0;
  /** Pieces that may touch, two numbers each, and what is known about each pair. */
  private pairs = new Int32Array(1024);
  private pairCount = 0;
  /** Which pairs are close enough to push each other in this round. */
  private active = new Int32Array(1024);
  private activeCount = 0;
  private contact = new Float64Array(1024 * 6);
  /** Movement since the pairs were found, as a limit for the fastest point. */
  private travelled = 0;
  /** Rounds left until the rope has its full thickness. */
  private growing = 0;
  private margin = 0;
  /** Furthest movement in the last round, in centimetres. */
  moved = 0;
  readonly part: ShapePart | undefined;
  readonly options: Options;
  searches = 0;
  private rounds = 0;

  constructor(
    inputs: readonly StrandInput[],
    part: ShapePart | undefined,
    options: Partial<Options> = {},
  ) {
    this.part = part;
    this.options = { ...DEFAULTS, ...options };
    const lines = inputs.map((input) =>
      input.fixed
        ? Float64Array.from(input.points)
        : spread(input.points, this.options.spacing * input.thickness),
    );
    const total = lines.reduce((sum, line) => sum + line.length / 3, 0);
    this.z = new Float64Array(total * 3);
    let first = 0;
    inputs.forEach((input, i) => {
      const line = lines[i] as Float64Array;
      this.z.set(line, first * 3);
      const { name, thickness, fixed = false } = input;
      this.strands.push({
        name,
        thickness,
        fullThickness: input.growsTo?.thickness ?? thickness,
        goal: input.growsTo?.points,
        limit: input.limit,
        ...(input.ignores && { ignores: input.ignores }),
        fixed,
        first,
        count: line.length / 3,
      });
      first += line.length / 3;
    });
    this.push = new Float64Array(total * 3);
    this.wish = new Float64Array(total * 3);
    this.room = new Float64Array(total);
    this.holds = new Float64Array(total);
    this.touched = new Float64Array(total);
    this.grips = new Float64Array(total).fill(this.options.grip / 3);
    this.went = new Float64Array(total * 3);
    this.strandOf = new Int32Array(total);
    this.free = new Uint8Array(total);
    this.stays = new Uint8Array(total);
    this.knotted = new Uint8Array(total);
    if (inputs.some((input) => input.growsTo)) this.growing = GROWING;
    this.prepare(total);
  }

  private prepare(total: number) {
    this.total = total;
    const pulls = new Map(this.stretches.map(({ first, pull }) => [first, pull]));
    this.stretches = [];
    this.strands.forEach((strand, s) => {
      const { first, count, fixed } = strand;
      let start = first;
      for (let i = first; i < first + count; i++) {
        this.strandOf[i] = s;
        const isEnd = i === first || i === first + count - 1;
        this.free[i] = fixed || isEnd || this.stays[i] ? 0 : 1;
        if (fixed || this.free[i]) continue;
        if (i - start > 1) {
          const size = () => new Float64Array(i - start - 1);
          const factor = { main: size(), one: size(), two: size() };
          const rests = start > first && i < first + count - 1;
          const { limit } = strand;
          const pull = limit === undefined ? 1 : (pulls.get(start) ?? LEAST_PULL);
          const piece = { first: start, count: i - start + 1 };
          this.stretches.push({ ...piece, strand, rests, limit, pull, factor });
        }
        start = i;
      }
    });
    this.margin = MARGIN * Math.min(...this.strands.map((s) => s.fullThickness));
    this.travelled = Number.POSITIVE_INFINITY;
  }

  /** Holds the point of a strand that is nearest to a place, or lets go of everything held. */
  hold(strand: number, place: readonly [number, number, number]): void {
    const { first, count } = this.strands[strand] as Strand;
    let best = first;
    let least = Number.POSITIVE_INFINITY;
    for (let i = first; i < first + count; i++) {
      let sum = 0;
      for (let axis = 0; axis < 3; axis++) {
        sum += ((this.z[i * 3 + axis] as number) - (place[axis] as number)) ** 2;
      }
      if (sum < least) [least, best] = [sum, i];
    }
    this.stays[best] = 1;
    this.prepare(this.total);
  }

  release(): void {
    this.stays.fill(0);
    this.prepare(this.total);
  }

  /**
   * Locks tight knots: rope in them stays, and no longer runs through. It stands for the friction in
   * a knot that is pulled tight. Returns how many points are locked.
   */
  lock(): number {
    const { strands, knotted, stays, z } = this;
    let locked = 0;
    for (const { fixed, limit, first, count, thickness } of strands) {
      if (fixed || limit !== undefined) continue;
      const gap = Math.ceil((LOCK_GAP * thickness) / (lengthOf(z, first, count) / (count - 1)));
      let last = -1;
      for (let i = first; i < first + count; i++) {
        if (!knotted[i]) continue;
        if (last >= 0 && i - last <= gap) for (let k = last; k < i; k++) stays[k] = 1;
        stays[i] = 1;
        last = i;
      }
      for (let i = first; i < first + count; i++) locked += stays[i] as number;
    }
    this.prepare(this.total);
    return locked;
  }

  points(strand: number): Float64Array {
    const { first, count } = this.strands[strand] as Strand;
    return this.z.slice(first * 3, (first + count) * 3);
  }

  /** Length of all strands that can move, in centimetres. */
  get length(): number {
    let total = 0;
    for (const { fixed, limit, first, count } of this.strands) {
      if (!fixed && limit === undefined) total += lengthOf(this.z, first, count);
    }
    return total;
  }

  /** One round. No point moves further than `most`, in centimetres. */
  round(most: number): void {
    this.grow();
    this.dropPoints();
    if (this.travelled * 2 > this.margin) this.findPairs();
    this.measure();
    this.pull(most);
    this.separate();
    this.move(most);
    if (this.rounds++ % this.options.slides === 0) this.slide();
  }

  /** Rope laid thinner than it is gets thicker, slowly enough for strands to make room. */
  private grow() {
    if (this.growing === 0) return;
    const part = 1 / this.growing;
    for (const strand of this.strands) {
      const { goal, first, count, fixed } = strand;
      strand.thickness += (strand.fullThickness - strand.thickness) * part;
      if (!goal) continue;
      for (let i = 0; i < count; i += fixed ? 1 : count - 1) {
        const from = fixed ? i : i === 0 ? 0 : goal.length / 3 - 1;
        for (let axis = 0; axis < 3; axis++) {
          const k = (first + i) * 3 + axis;
          this.z[k] =
            (this.z[k] as number) +
            ((goal[from * 3 + axis] as number) - (this.z[k] as number)) * part;
        }
      }
    }
    this.growing--;
    this.travelled = Number.POSITIVE_INFINITY;
  }

  /** Whether all strands have their full thickness. */
  get grown(): boolean {
    return this.growing === 0;
  }

  /** Spreads the points of each strand evenly along it, as if rope ran without friction. */
  private slide() {
    const { z } = this;
    let furthest = 0;
    for (const { first, count, rests } of this.stretches) {
      if (rests) continue;
      const each = lengthOf(z, first, count) / (count - 1);
      const old = z.slice(first * 3, (first + count) * 3);
      let i = 0;
      let passed = 0;
      let piece = distanceOf(old, 0, 1);
      for (let n = 1; n < count - 1; n++) {
        const at = n * each;
        while (i < count - 2 && passed + piece < at) {
          passed += piece;
          i++;
          piece = distanceOf(old, i, i + 1);
        }
        const t = piece > 0 ? Math.min(1, (at - passed) / piece) : 0;
        const k = (first + n) * 3;
        curve(old, count, i, t, z, k);
        const x = (z[k] as number) - (old[n * 3] as number);
        const y = (z[k + 1] as number) - (old[n * 3 + 1] as number);
        const w = (z[k + 2] as number) - (old[n * 3 + 2] as number);
        furthest = Math.max(furthest, x * x + y * y + w * w);
      }
    }
    // Points that moved along the rope are near other points now, so the pairs change as well.
    this.travelled += Math.sqrt(furthest);
  }

  /** Each strand gets as short as it can, held back by where it is and by what pushes it. */
  private pull(most: number) {
    const { z, push, wish, holds, touched, grips } = this;
    const { stiffness, hold } = this.options;
    wish.set(z);
    for (const stretch of this.stretches) {
      const { first, count, factor, limit } = stretch;
      if (stretch.rests) continue;
      if (limit !== undefined) {
        // Pulls harder as long as it is too long, and less when it has rope to spare.
        const over = lengthOf(z, first, count) / limit - 1;
        stretch.pull = Math.min(MOST_PULL, Math.max(LEAST_PULL, stretch.pull + over * PULL_CHANGE));
      }
      // Rope close to a contact is held a little as well, so that the change is gradual.
      const last = first + count - 1;
      for (let i = first; i <= last; i++) {
        holds[i] = (touched[i] as number) * (grips[i] as number);
      }
      for (let i = first + 1; i <= last; i++) {
        holds[i] = Math.max(holds[i] as number, (holds[i - 1] as number) * 0.5);
      }
      for (let i = last - 1; i >= first; i--) {
        holds[i] = Math.max(holds[i] as number, (holds[i + 1] as number) * 0.5);
      }
      for (let i = first; i <= last; i++) holds[i] = hold + (holds[i] as number);
      factorise(factor, holds, first, stiffness, stretch.pull);
      solve(factor, z, push, wish, first, count, holds, stiffness, stretch.pull);
      // A wish far away would make contacts push against it far too much.
      for (let i = first + 1; i < last; i++) {
        const k = i * 3;
        const x = (wish[k] as number) - (z[k] as number);
        const y = (wish[k + 1] as number) - (z[k + 1] as number);
        const w = (wish[k + 2] as number) - (z[k + 2] as number);
        const distance = Math.sqrt(x * x + y * y + w * w);
        const limit = Math.min(most, SAFE * (this.room[i] as number));
        if (distance > limit) shift(wish, k, x, y, w, limit / distance - 1);
      }
    }
  }

  /** Finds how each watched pair lies: the direction between them, and where on the pieces. */
  private measure() {
    const { z, pairs, contact, room, strandOf, strands } = this;
    room.fill(this.margin / MARGIN);
    this.knotted.fill(0);
    this.activeCount = 0;
    for (let p = 0; p < this.pairCount; p++) {
      const i = pairs[p * 2] as number;
      const j = pairs[p * 2 + 1] as number;
      const c = p * 6;
      nearest(z, i, j, contact, c);
      const distance = contact[c + 5] as number;
      if (distance < (room[i] as number)) room[i] = distance;
      if (distance < (room[i + 1] as number)) room[i + 1] = distance;
      if (distance < (room[j] as number)) room[j] = distance;
      if (distance < (room[j + 1] as number)) room[j + 1] = distance;
      const touching =
        ((strands[strandOf[i] as number] as Strand).thickness +
          (strands[strandOf[j] as number] as Strand).thickness) /
        2;
      if (distance < touching * CLOSE) this.active[this.activeCount++] = p;
      if (distance < touching * 1.1) this.markKnot(i, j);
      contact[c + 5] = touching;
    }
  }

  /** Partner strands touch all along, and that is no knot. So the place along the strand counts. */
  private markKnot(i: number, j: number) {
    const a = this.strands[this.strandOf[i] as number] as Strand;
    const b = this.strands[this.strandOf[j] as number] as Strand;
    if (a.fixed || b.fixed || a.limit !== undefined || b.limit !== undefined) return;
    const reach = (KNOT_REACH / this.options.spacing) | 0;
    const apart = Math.abs((i - a.first) / a.count - (j - b.first) / b.count) * a.count;
    if (apart < reach) return;
    this.knotted[i] = 1;
    this.knotted[j] = 1;
  }

  /** Moves the wished places apart until nothing touches too deeply. */
  private separate() {
    const { wish, push, pairs, contact, free, part, total } = this;
    // Wished places include what contacts pushed before, so a rope at rest stays at rest.
    for (let i = 0; i < total * 3; i++) wish[i] = (wish[i] as number) + (push[i] as number);
    const before = push;
    before.set(wish);
    for (let pass = 0; pass < this.options.passes; pass++) {
      this.limitBends();
      const back = pass % 2 === 1;
      for (let n = 0; n < this.activeCount; n++) {
        const p = this.active[back ? this.activeCount - 1 - n : n] as number;
        const i = (pairs[p * 2] as number) * 3;
        const j = (pairs[p * 2 + 1] as number) * 3;
        const c = p * 6;
        const x = contact[c] as number;
        const y = contact[c + 1] as number;
        const w = contact[c + 2] as number;
        const s = contact[c + 3] as number;
        const t = contact[c + 4] as number;
        const gap =
          x *
            ((wish[i] as number) * (1 - s) +
              (wish[i + 3] as number) * s -
              (wish[j] as number) * (1 - t) -
              (wish[j + 3] as number) * t) +
          y *
            ((wish[i + 1] as number) * (1 - s) +
              (wish[i + 4] as number) * s -
              (wish[j + 1] as number) * (1 - t) -
              (wish[j + 4] as number) * t) +
          w *
            ((wish[i + 2] as number) * (1 - s) +
              (wish[i + 5] as number) * s -
              (wish[j + 2] as number) * (1 - t) -
              (wish[j + 5] as number) * t);
        const depth = (contact[c + 5] as number) - gap;
        if (depth <= 0) continue;
        const a = (1 - s) * (free[i / 3] as number);
        const b = s * (free[i / 3 + 1] as number);
        const d = (1 - t) * (free[j / 3] as number);
        const e = t * (free[j / 3 + 1] as number);
        const weight = a * (1 - s) + b * s + d * (1 - t) + e * t;
        if (weight < 1e-9) continue;
        const by = depth / weight;
        shift(wish, i, x, y, w, a * by);
        shift(wish, i + 3, x, y, w, b * by);
        shift(wish, j, x, y, w, -d * by);
        shift(wish, j + 3, x, y, w, -e * by);
      }
      if (part) {
        for (const { first, count, strand } of this.stretches) {
          const { thickness } = strand;
          for (let i = first + 1; i < first + count - 1; i++) {
            const at = {
              x: wish[i * 3] as number,
              y: wish[i * 3 + 1] as number,
              z: wish[i * 3 + 2] as number,
            };
            const depth = thickness / 2 - part.distance(at);
            if (depth <= 0) continue;
            const out = part.normal(at);
            shift(wish, i * 3, out.x, out.y, out.z, depth);
          }
        }
      }
    }
    for (let i = 0; i < total; i++) {
      let sum = 0;
      for (let k = i * 3; k < i * 3 + 3; k++) {
        push[k] = ((before[k] as number) - (wish[k] as number)) * this.options.memory;
        sum += (push[k] as number) ** 2;
      }
      this.touched[i] = sum > 1e-10 ? 1 : (this.touched[i] as number) * 0.8;
    }
  }

  /** Keeps places on both sides of a bend as far apart as on a circle of the smallest radius. */
  private limitBends() {
    const { wish, free } = this;
    for (const { first, count, strand } of this.stretches) {
      const { thickness } = strand;
      const spacing = lengthOf(this.z, first, count) / (count - 1);
      const reach = Math.max(1, Math.round((this.options.bend * thickness) / spacing));
      const half = (reach * spacing) / (this.options.bend * thickness);
      // The chord of an arc, with a series instead of a sine.
      const h2 = half * half;
      const sine = half * (1 - (h2 / 6) * (1 - (h2 / 20) * (1 - h2 / 42)));
      const least = 2 * this.options.bend * thickness * sine;
      for (let i = first; i + 2 * reach < first + count; i++) {
        const a = i * 3;
        const b = (i + 2 * reach) * 3;
        const x = (wish[b] as number) - (wish[a] as number);
        const y = (wish[b + 1] as number) - (wish[a + 1] as number);
        const z = (wish[b + 2] as number) - (wish[a + 2] as number);
        const distance = Math.sqrt(x * x + y * y + z * z);
        if (distance >= least || distance < 1e-9) continue;
        // The middle moves back as the sides move apart, so the bend opens and stays in place.
        const m = (i + reach) * 3;
        const mx = (wish[m] as number) - ((wish[a] as number) + (wish[b] as number)) / 2;
        const my =
          (wish[m + 1] as number) - ((wish[a + 1] as number) + (wish[b + 1] as number)) / 2;
        const mz =
          (wish[m + 2] as number) - ((wish[a + 2] as number) + (wish[b + 2] as number)) / 2;
        const by = (least - distance) / distance / 4;
        const f = free[i] as number;
        const g = free[i + 2 * reach] as number;
        wish[a] = (wish[a] as number) - x * by * f;
        wish[a + 1] = (wish[a + 1] as number) - y * by * f;
        wish[a + 2] = (wish[a + 2] as number) - z * by * f;
        wish[b] = (wish[b] as number) + x * by * g;
        wish[b + 1] = (wish[b + 1] as number) + y * by * g;
        wish[b + 2] = (wish[b + 2] as number) + z * by * g;
        const back = -Math.min(0.25, by);
        shift(wish, m, mx, my, mz, back);
      }
    }
  }

  /** Goes towards the wished places, but never so far that two strands could get through each other. */
  private move(most: number) {
    const { z, wish, room, free, total } = this;
    let furthest = 0;
    for (let i = 0; i < total; i++) {
      if (!free[i]) continue;
      const k = i * 3;
      const x = (wish[k] as number) - (z[k] as number);
      const y = (wish[k + 1] as number) - (z[k + 1] as number);
      const w = (wish[k + 2] as number) - (z[k + 2] as number);
      const distance = Math.sqrt(x * x + y * y + w * w);
      const { thickness } = this.strands[this.strandOf[i] as number] as Strand;
      const calm = (this.touched[i] as number) > 0.5 ? this.options.calm : 1;
      const limit = Math.min(most, SAFE * (room[i] as number), calm * thickness);
      const by = distance > limit ? limit / distance : 1;
      shift(z, k, x, y, w, by);
      // A point that keeps going the same way may go faster. One that turns back has to slow down.
      const { went, grips } = this;
      const same =
        x * (went[k] as number) + y * (went[k + 1] as number) + w * (went[k + 2] as number);
      went[k] = x;
      went[k + 1] = y;
      went[k + 2] = w;
      grips[i] =
        same > 0
          ? Math.max(this.options.loosest, (grips[i] as number) * FASTER)
          : Math.min(this.options.grip, (grips[i] as number) * SLOWER);
      furthest = Math.max(furthest, distance * by);
    }
    this.moved = furthest;
    this.travelled += furthest;
  }

  /** Lists all pieces close enough to touch before the next search. */
  private findPairs() {
    this.searches++;
    this.travelled = 0;
    const { z, strands, strandOf, total } = this;
    let longest = 0;
    let thickest = 0;
    for (const { first, count, thickness } of strands) {
      thickest = Math.max(thickest, thickness);
      for (let i = first; i < first + count - 1; i++) {
        longest = Math.max(longest, distanceOf(z, i, i + 1));
      }
    }
    const reach = thickest + 2 * this.margin;
    const cell = reach + longest;
    const size = 1 << Math.ceil(Math.log2(total * 2));
    const heads = new Int32Array(size).fill(-1);
    const next = new Int32Array(total);
    const place = (k: number) => Math.floor(((z[k] as number) + (z[k + 3] as number)) / 2 / cell);
    const hash = (x: number, y: number, w: number) =>
      ((x * 73856093) ^ (y * 19349663) ^ (w * 83492791)) & (size - 1);
    this.pairCount = 0;
    for (const strand of strands) {
      const { first, count, thickness, fixed } = strand;
      const spacing = lengthOf(z, first, count) / (count - 1);
      const near = Math.ceil((SAME_BEND * thickness) / spacing);
      for (let i = first; i < first + count - 1; i++) {
        const x = place(i * 3);
        const y = place(i * 3 + 1);
        const w = place(i * 3 + 2);
        const seen: number[] = [];
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            for (let dw = -1; dw <= 1; dw++) {
              const h = hash(x + dx, y + dy, w + dw);
              if (seen.includes(h)) continue;
              seen.push(h);
              for (let j = heads[h] as number; j >= 0; j = next[j] as number) {
                const s = strandOf[j] as number;
                if (s === strandOf[i] ? i - j <= near : fixed && (strands[s] as Strand).fixed) {
                  continue;
                }
                if (fixed && (strands[s] as Strand).fixed) continue;
                // Most are too far away, which the middles of both pieces show already.
                const far =
                  ((z[i * 3] as number) +
                    (z[i * 3 + 3] as number) -
                    (z[j * 3] as number) -
                    (z[j * 3 + 3] as number)) **
                    2 +
                  ((z[i * 3 + 1] as number) +
                    (z[i * 3 + 4] as number) -
                    (z[j * 3 + 1] as number) -
                    (z[j * 3 + 4] as number)) **
                    2 +
                  ((z[i * 3 + 2] as number) +
                    (z[i * 3 + 5] as number) -
                    (z[j * 3 + 2] as number) -
                    (z[j * 3 + 5] as number)) **
                    2;
                if (far > 4 * cell * cell) continue;
                nearest(z, i, j, SCRATCH, 0);
                const touching = (thickness + (strands[s] as Strand).thickness) / 2;
                if ((SCRATCH[5] as number) >= touching + 2 * this.margin) continue;
                if (!isIgnored(strands[s] as Strand, strand)) this.addPair(i, j);
              }
            }
          }
        }
        const h = hash(x, y, w);
        next[i] = heads[h] as number;
        heads[h] = i;
      }
    }
  }

  private addPair(i: number, j: number) {
    if (this.pairCount * 2 + 2 > this.pairs.length) {
      const pairs = new Int32Array(this.pairs.length * 2);
      pairs.set(this.pairs);
      this.pairs = pairs;
      this.active = new Int32Array(pairs.length / 2);
      this.contact = new Float64Array(this.pairs.length * 3);
    }
    this.pairs[this.pairCount * 2] = i;
    this.pairs[this.pairCount * 2 + 1] = j;
    this.pairCount++;
  }

  get contacts(): number {
    return this.pairCount;
  }

  get size(): number {
    return this.total;
  }

  /** A shorter strand needs fewer points. Only points on nearly straight rope are left out. */
  private dropPoints() {
    const keep: boolean[] = new Array(this.total).fill(true);
    let dropped = 0;
    for (const { first, count, strand, rests } of this.stretches) {
      if (rests) continue;
      const { thickness } = strand;
      const spacing = this.options.spacing * thickness;
      const wanted = Math.max(4, Math.round(lengthOf(this.z, first, count) / spacing));
      let extra = count - 1 - wanted;
      if (extra < count * 0.1) continue;
      const every = Math.max(2, Math.floor(count / extra / 2));
      for (let i = first + 2; i < first + count - 2 && extra > 0; i += every) {
        if (bulge(this.z, i) > 0.02 * thickness) continue;
        keep[i] = false;
        dropped++;
        extra--;
      }
    }
    if (dropped === 0) return;
    let to = 0;
    for (const strand of this.strands) {
      const start = to;
      for (let i = strand.first; i < strand.first + strand.count; i++) {
        if (!keep[i]) continue;
        this.stays[to] = this.stays[i] as number;
        this.touched[to] = this.touched[i] as number;
        this.grips[to] = this.grips[i] as number;
        for (let axis = 0; axis < 3; axis++) {
          this.z[to * 3 + axis] = this.z[i * 3 + axis] as number;
          this.push[to * 3 + axis] = this.push[i * 3 + axis] as number;
          this.went[to * 3 + axis] = this.went[i * 3 + axis] as number;
        }
        to++;
      }
      strand.first = start;
      strand.count = to - start;
    }
    this.prepare(to);
  }
}

type Named = Pick<StrandInput, 'name' | 'ignores'>;

/** Whether two strands do not push each other. */
export const isIgnored = (a: Named, b: Named): boolean =>
  (a.ignores?.has(b.name) || b.ignores?.has(a.name)) ?? false;

const SCRATCH = new Float64Array(6);

/** A place on a smooth curve through the points, after point `i`. Straight lines would cut corners. */
function curve(z: Float64Array, count: number, i: number, t: number, out: Float64Array, o: number) {
  const before = Math.max(i - 1, 0) * 3;
  const after = Math.min(i + 2, count - 1) * 3;
  const a = -t * (1 - t) * (1 - t) * 0.5;
  const b = 1 + t * t * (1.5 * t - 2.5);
  const c = t * (0.5 + t * (2 - 1.5 * t));
  const d = t * t * (t - 1) * 0.5;
  for (let axis = 0; axis < 3; axis++) {
    out[o + axis] =
      a * (z[before + axis] as number) +
      b * (z[i * 3 + axis] as number) +
      c * (z[i * 3 + 3 + axis] as number) +
      d * (z[after + axis] as number);
  }
}

function shift(at: Float64Array, k: number, x: number, y: number, z: number, by: number) {
  at[k] = (at[k] as number) + x * by;
  at[k + 1] = (at[k + 1] as number) + y * by;
  at[k + 2] = (at[k + 2] as number) + z * by;
}

function distanceOf(z: ArrayLike<number>, i: number, j: number): number {
  const x = (z[i * 3] as number) - (z[j * 3] as number);
  const y = (z[i * 3 + 1] as number) - (z[j * 3 + 1] as number);
  const w = (z[i * 3 + 2] as number) - (z[j * 3 + 2] as number);
  return Math.sqrt(x * x + y * y + w * w);
}

export function lengthOf(z: ArrayLike<number>, first: number, count: number): number {
  let total = 0;
  for (let i = first; i < first + count - 1; i++) total += distanceOf(z, i, i + 1);
  return total;
}

/** How far a point is beside the middle of its neighbours. */
function bulge(z: ArrayLike<number>, i: number): number {
  let sum = 0;
  for (let k = i * 3; k < i * 3 + 3; k++) {
    const by = (z[k] as number) - ((z[k - 3] as number) + (z[k + 3] as number)) / 2;
    sum += by * by;
  }
  return Math.sqrt(sum);
}

/** Evenly spaced points along a line. */
export function spread(points: ArrayLike<number>, spacing: number): Float64Array {
  const count = points.length / 3;
  const pieces = Math.max(4, Math.round(lengthOf(points, 0, count) / spacing));
  const each = lengthOf(points, 0, count) / pieces;
  const out = new Float64Array((pieces + 1) * 3);
  let i = 0;
  let passed = 0;
  let piece = distanceOf(points, 0, 1);
  for (let n = 0; n <= pieces; n++) {
    const at = n * each;
    while (i < count - 2 && passed + piece < at) {
      passed += piece;
      i++;
      piece = distanceOf(points, i, i + 1);
    }
    const t = piece > 0 ? Math.min(1, (at - passed) / piece) : 0;
    for (let axis = 0; axis < 3; axis++) {
      const from = points[i * 3 + axis] as number;
      out[n * 3 + axis] = from + ((points[i * 3 + 3 + axis] as number) - from) * t;
    }
  }
  return out;
}

/**
 * The nearest places of two pieces. Writes the direction from the second to the first, the place on
 * each piece from 0 to 1, and the distance.
 */
export function nearest(z: ArrayLike<number>, i: number, j: number, out: Float64Array, o: number) {
  const a = i * 3;
  const b = j * 3;
  const ax = (z[a + 3] as number) - (z[a] as number);
  const ay = (z[a + 4] as number) - (z[a + 1] as number);
  const az = (z[a + 5] as number) - (z[a + 2] as number);
  const bx = (z[b + 3] as number) - (z[b] as number);
  const by = (z[b + 4] as number) - (z[b + 1] as number);
  const bz = (z[b + 5] as number) - (z[b + 2] as number);
  const gx = (z[a] as number) - (z[b] as number);
  const gy = (z[a + 1] as number) - (z[b + 1] as number);
  const gz = (z[a + 2] as number) - (z[b + 2] as number);
  const aa = ax * ax + ay * ay + az * az || 1e-12;
  const bb = bx * bx + by * by + bz * bz || 1e-12;
  const ab = ax * bx + ay * by + az * bz;
  const ag = ax * gx + ay * gy + az * gz;
  const bg = bx * gx + by * gy + bz * gz;
  const area = aa * bb - ab * ab;
  // Nearly parallel pieces touch all along, so the middle of the shared stretch is used.
  let s = area > 1e-6 * aa * bb ? clamp((ab * bg - ag * bb) / area) : 0.5;
  const free = (ab * s + bg) / bb;
  const t = clamp(free);
  if (t !== free) s = clamp((ab * t - ag) / aa);
  const x = gx + ax * s - bx * t;
  const y = gy + ay * s - by * t;
  const w = gz + az * s - bz * t;
  const distance = Math.sqrt(x * x + y * y + w * w);
  const by1 = 1 / (distance || 1);
  out[o] = x * by1;
  out[o + 1] = y * by1;
  out[o + 2] = w * by1;
  out[o + 3] = s;
  out[o + 4] = t;
  out[o + 5] = distance;
}

function clamp(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

/** A band matrix with two numbers beside the diagonal, split for quick solving. */
interface Factor {
  readonly main: Float64Array;
  readonly one: Float64Array;
  readonly two: Float64Array;
}

/** Pull and bending of a strand with both ends fixed. */
function factorise(
  { main, one, two }: Factor,
  holds: Float64Array,
  first: number,
  stiffness: number,
  pull: number,
) {
  const n = main.length;
  for (let i = 0; i < n; i++) {
    // The ends only hold places, not directions.
    const edges = (i === 0 ? 1 : 0) + (i === n - 1 ? 1 : 0);
    let d = (holds[first + 1 + i] as number) + 2 * pull + stiffness * (6 - edges);
    let e = i + 1 < n ? -pull - 4 * stiffness : 0;
    const f = i + 2 < n ? stiffness : 0;
    if (i >= 1) {
      d -= (one[i - 1] as number) ** 2 * (main[i - 1] as number);
      e -= (one[i - 1] as number) * (two[i - 1] as number) * (main[i - 1] as number);
    }
    if (i >= 2) d -= (two[i - 2] as number) ** 2 * (main[i - 2] as number);
    main[i] = d;
    one[i] = e / d;
    two[i] = f / d;
  }
}

/** Finds the wished places of one strand. Its ends stay. */
function solve(
  { main, one, two }: Factor,
  z: Float64Array,
  push: Float64Array,
  wish: Float64Array,
  first: number,
  count: number,
  holds: Float64Array,
  stiffness: number,
  pull: number,
) {
  const n = count - 2;
  for (let axis = 0; axis < 3; axis++) {
    const base = first * 3 + axis;
    const start = z[base] as number;
    const end = z[base + (count - 1) * 3] as number;
    let before = 0;
    let beforeThat = 0;
    for (let i = 0; i < n; i++) {
      const k = base + (i + 1) * 3;
      let value = (holds[first + 1 + i] as number) * ((z[k] as number) - (push[k] as number));
      if (i === 0) value += start * (pull + 2 * stiffness);
      if (i === 1) value -= start * stiffness;
      if (i === n - 1) value += end * (pull + 2 * stiffness);
      if (i === n - 2) value -= end * stiffness;
      if (i >= 1) value -= (one[i - 1] as number) * before;
      if (i >= 2) value -= (two[i - 2] as number) * beforeThat;
      wish[k] = value;
      beforeThat = before;
      before = value;
    }
    let after = 0;
    let afterThat = 0;
    for (let i = n - 1; i >= 0; i--) {
      const k = base + (i + 1) * 3;
      const value =
        (wish[k] as number) / (main[i] as number) -
        (one[i] as number) * after -
        (two[i] as number) * afterThat;
      wish[k] = value;
      afterThat = after;
      after = value;
    }
    wish[base] = start;
    wish[base + (count - 1) * 3] = end;
  }
}
