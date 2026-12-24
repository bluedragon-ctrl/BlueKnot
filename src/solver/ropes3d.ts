/**
 * Ropes as real strands in space. See `docs/ROPES3D.md`.
 *
 * Each strand is a chain of points with a thickness. Strands pull themselves as short as they can.
 * They push each other and the object away, and cannot bend too sharply. Over and under are not
 * stored anywhere: a strand lies on another because it cannot get through.
 *
 * It uses no random numbers, no clock, and no angle functions, as the rules for solvers say.
 */
import type { ShapePart } from '../shapes/shape.ts';

export interface StrandInput {
  readonly name: string;
  /** x, y, z of each point in turn. */
  readonly points: ArrayLike<number>;
  readonly thickness: number;
  /** It stays where it is, and others stop at it. */
  readonly fixed?: boolean;
  /** Strands it never pushes, by name, such as the knot that holds it. */
  readonly ignores?: ReadonlySet<string>;
  /** The other strand of a doubled rope, by name. Both stay side by side where they can. */
  readonly partner?: string;
  /** It gives way, pulling only a little, until it is stretched to this length, in centimetres. */
  readonly limit?: number;
  /**
   * Nothing pulls it. It keeps to the line where it starts, and only leaves it where strands push
   * it, or where it would bend too sharply. With a `limit`, it still gets no longer than that.
   */
  readonly keeps?: boolean;
  /**
   * Which points stay where they are, 1 for each of them. Both ends always do. The points of such a
   * strand are used as given. Others are first spread evenly.
   */
  readonly stays?: Uint8Array;
  /**
   * Its thickness once thin rope has grown, and as many points. Those that stay are led to their
   * place there meanwhile.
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
  /** Pairs this much further apart than touching are watched, in thicknesses. */
  readonly margin: number;
}

/**
 * How two pieces that are near each other part. `up` says how far the first lies above the second,
 * from -1 to 1, and `near` how far apart they are, compared to touching. With `over` the first rises
 * over the second, and with `under` the second over the first. `pass` lets them through each other,
 * and `apart` pushes them the shortest way.
 */
export type Order = (
  i: number,
  j: number,
  up: number,
  near: number,
) => 'over' | 'under' | 'pass' | 'apart';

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
  margin: 0.5,
};

interface Strand {
  readonly name: string;
  thickness: number;
  readonly fullThickness: number;
  readonly ignores?: ReadonlySet<string>;
  readonly partner: string | undefined;
  readonly limit: number | undefined;
  /** The line it keeps to. */
  readonly home: Float64Array | undefined;
  readonly fixed: boolean;
  first: number;
  count: number;
  /** For how many rounds in a row it has not moved. */
  still: number;
  /** It is left out of the calculation until something comes near. */
  rests: boolean;
}

/** Free rope between two points that stay: the ends of a strand, a held place or a locked knot. */
interface Stretch {
  readonly first: number;
  readonly count: number;
  readonly strand: Strand;
  /** Rope between two locked places. Nothing pulls it, so it rests unless something pushes it. */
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
/** Partner strands further apart than this, in thicknesses, pull each other back... */
const BESIDE = 1.15;
/** ...this strongly, compared to the pull of the rope. More would press them into what is between. */
const TOGETHER = 0.1;
/** ...but as if they were not further apart than this, in thicknesses. */
const FAR = 0.5;
/** How strongly a strand keeps to its line. More would leave sharp bends as they are. */
const KEEP = 0.3;
/** ...but as if it were not further away than this, in thicknesses, so that contacts win. */
const KEEP_FAR = 0.1;
/** Points searched for the partner of the next point. */
const MATE_REACH = 12;
/** How many points the nearest place on the partner can shift along it at a time. */
const MATE_SHIFT = 4;
/** Rounds in which thin rope grows to its full thickness. */
const GROWING = 100;
/** Pairs are found again after this many rounds of growing. Points hardly move then. */
const SEARCH_GROWING = 5;
/** Rope that moves less than this in a round, in centimetres, stays where it is... */
const STILL = 1e-9;
/** ...and rests after this many rounds. */
const STILL_ROUNDS = 20;
/** Rope further apart than this does not push, compared to touching. */
const TOUCHING = 1.02;
/** A point with less than this share in a contact does not count. */
const HARDLY = 1e-6;
/** Pairs nearer than this can push each other in the same round, compared to touching. */
const CLOSE = 1.25;
/** How strongly a strand with limited length pulls at least and at most, and how quickly it changes. */
const LEAST_PULL = 0.3;
const MOST_PULL = 20;
const PULL_CHANGE = 2;
/** Added to distances that are only compared roughly, in centimetres. */
const ROUNDING = 1e-9;
/** Centre lines nearer than this, in centimetres, have no direction between them. */
const SAME_PLACE = 1e-9;
/** Rope between two touching places of a knot is locked with them if it is shorter, in thicknesses. */
const LOCK_GAP = 4;
/** Why a point stays: it is held, or belongs to a locked knot. */
const HELD = 1;
const LOCKED = 2;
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
  /** The wished places before contacts change them. Between rounds, it is used for copies. */
  private before: Float64Array;
  /** Distance from each point to the centre line of the nearest strand that it could hit. */
  private room: Float64Array;
  /** How strongly each point holds on to its place, and how much it was touched lately. */
  private holds: Float64Array;
  private touched: Float64Array;
  private grips: Float64Array;
  /** Where each point went in the last round. */
  private went: Float64Array;
  /** For each point, the nearest one of the partner strand, or -1. */
  private mates: Int32Array;
  /** For each point, its place on the line it keeps to, as a number between two points there. */
  private homes: Float64Array;
  /** How strongly it is pulled there, and to which place. */
  private ties: Float64Array;
  private tiedTo: Float64Array;
  private strandOf: Int32Array;
  private free: Uint8Array;
  /** Points that are held, or that belong to a locked knot. */
  private stays: Uint8Array;
  /**
   * For each stretch with limited length, at its first point: how strongly it pulled last, or 0. It
   * is kept by point, as points are numbered again when some are left out.
   */
  private pulls: Float64Array;
  /** Where points that stay go while rope grows. */
  private goals: Float64Array;
  /** Points that lately touched rope from elsewhere in the same knot. */
  private knotted: Uint8Array;
  private total = 0;
  /** Pieces that may touch, two numbers each, and what is known about each pair. */
  private pairs = new Int32Array(1024);
  private pairCount = 0;
  /** How far apart the pieces of each pair were when it was found. */
  private apart = new Float64Array(512);
  /**
   * The pairs close enough to push each other in this round, with what is known about each: the
   * direction between them, the place on each piece, and how far apart they have to be.
   */
  private active = new Int32Array(1024);
  private activeCount = 0;
  private contact = new Float64Array(512 * 6);
  /** Those of them between rope that moves and rope that rests. */
  private readonly besideRest: number[] = [];
  /** When each contact was looked at last, and when each piece was moved last, as counts of looks. */
  private looked = new Int32Array(512);
  private changed: Int32Array;
  private looks = 0;
  /** The same for each point, when it was compared to the object last. */
  private outside: Int32Array;
  /** Where the points were when the pairs were found. Empty when they have to be found again. */
  private searched = new Float64Array(0);
  /** How far any point has moved since, in centimetres. */
  private strayed = 0;
  /** Rounds left until the rope has its full thickness. */
  private growing = 0;
  private margin = 0;
  /** Furthest movement in the last round, in centimetres. */
  moved = 0;
  readonly part: ShapePart | undefined;
  readonly options: Options;
  /** Decides how ropes part that a hand moves into each other. Without it, they never pass. */
  order: Order | undefined;
  /** Keeps all points, for rope that a hand makes longer. */
  keepsPoints = false;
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
      input.fixed || input.stays
        ? Float64Array.from(input.points)
        : spread(input.points, this.options.spacing * input.thickness),
    );
    const total = lines.reduce((sum, line) => sum + line.length / 3, 0);
    this.z = new Float64Array(total * 3);
    this.goals = new Float64Array(total * 3);
    this.stays = new Uint8Array(total);
    this.pulls = new Float64Array(total);
    let first = 0;
    inputs.forEach((input, i) => {
      const line = lines[i] as Float64Array;
      this.z.set(line, first * 3);
      if (input.stays) this.stays.set(input.stays, first);
      const goal = input.growsTo?.points ?? line;
      if (goal.length !== line.length) throw new Error(`Strand "${input.name}" cannot grow`);
      this.goals.set(goal, first * 3);
      const { name, thickness, fixed = false } = input;
      this.strands.push({
        name,
        thickness,
        fullThickness: input.growsTo?.thickness ?? thickness,
        limit: input.limit,
        home: input.keeps ? line.slice() : undefined,
        partner: input.partner,
        ...(input.ignores && { ignores: input.ignores }),
        fixed,
        first,
        count: line.length / 3,
        still: 0,
        rests: false,
      });
      first += line.length / 3;
    });
    this.push = new Float64Array(total * 3);
    this.wish = new Float64Array(total * 3);
    this.before = new Float64Array(total * 3);
    this.room = new Float64Array(total);
    this.holds = new Float64Array(total);
    this.touched = new Float64Array(total);
    this.grips = new Float64Array(total).fill(this.options.grip / 3);
    this.went = new Float64Array(total * 3);
    this.mates = new Int32Array(total);
    this.homes = new Float64Array(total);
    for (const { first, count } of this.strands) {
      for (let i = 0; i < count; i++) this.homes[first + i] = i;
    }
    this.ties = new Float64Array(total);
    this.tiedTo = new Float64Array(total * 3);
    this.strandOf = new Int32Array(total);
    this.free = new Uint8Array(total);
    this.knotted = new Uint8Array(total);
    this.changed = new Int32Array(total);
    this.outside = new Int32Array(total);
    if (inputs.some((input) => input.growsTo)) this.growing = GROWING;
    this.prepare(total);
  }

  private prepare(total: number) {
    this.total = total;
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
          const rests = this.stays[start] === LOCKED && this.stays[i] === LOCKED;
          const { limit } = strand;
          const least = strand.home ? 0 : LEAST_PULL;
          const pull = limit !== undefined ? this.pulls[start] || least : strand.home ? 0 : 1;
          const piece = { first: start, count: i - start + 1 };
          this.stretches.push({ ...piece, strand, rests, limit, pull, factor });
        }
        start = i;
      }
    });
    this.margin = this.options.margin * Math.min(...this.strands.map((s) => s.fullThickness));
    this.searched = new Float64Array(0);
    // Only strands with a partner set these again, so others would keep what is left at their points.
    this.ties.fill(0);
    this.findMates();
  }

  /** Looks for partners from the start of both strands on, so that every place finds its own. */
  private findMates() {
    const { mates, strands, z } = this;
    mates.fill(-1);
    for (const { first, count, partner } of strands) {
      const other = strands.find(({ name }) => name === partner);
      if (!other) continue;
      let near = 0;
      const scale = other.count / count;
      for (let i = 0; i < count; i++) {
        // Both can have different lengths, as one lies outside of the other in a bend.
        const from = Math.max(near, Math.floor(i * scale) - MATE_REACH);
        const to = Math.min(other.count - 1, Math.max(from, Math.ceil(i * scale) + MATE_REACH));
        near = from;
        for (let k = from; k <= Math.min(to, from + MATE_REACH); k++) {
          const now = distanceOf(z, first + i, other.first + k);
          if (now < distanceOf(z, first + i, other.first + near)) near = k;
        }
        mates[first + i] = other.first + near;
      }
    }
  }

  /** Partner strands that drift apart are pulled together, but only sideways. */
  private keepTogether() {
    const { mates, ties, tiedTo, strands, z } = this;
    for (const { first, count, partner, thickness, rests } of strands) {
      if (rests || partner === undefined || (mates[first] as number) < 0) continue;
      const other = strands[this.strandOf[mates[first] as number] as number] as Strand;
      const last = other.first + other.count - 1;
      for (let i = first; i < first + count; i++) {
        const mate = mates[i] as number;
        let near = mate;
        let away = distanceOf(z, i, near);
        const to = Math.min(last, mate + MATE_SHIFT);
        for (let k = Math.max(other.first, mate - MATE_SHIFT); k <= to; k++) {
          const now = distanceOf(z, i, k);
          if (now < away) [near, away] = [k, now];
        }
        mates[i] = near;
        const least = BESIDE * thickness;
        ties[i] = away > least ? TOGETHER : 0;
        if (away <= least) continue;
        // Far apart, the pull does not grow any more, or it would win against contacts.
        const by = Math.min(away - least, FAR * thickness) / away;
        for (let axis = 0; axis < 3; axis++) {
          const at = z[i * 3 + axis] as number;
          tiedTo[i * 3 + axis] = at + ((z[near * 3 + axis] as number) - at) * by;
        }
      }
    }
  }

  /** Leads strands back to the line they keep to, wherever nothing keeps them from it. */
  private keepToLine() {
    const { homes, ties, tiedTo, z } = this;
    for (const { first, count, home, thickness, rests } of this.strands) {
      if (!home || rests) continue;
      const last = home.length / 3 - 1;
      for (let i = first; i < first + count; i++) {
        let near = Math.round(homes[i] as number);
        let least = awayFrom(z, i, home, near);
        // Goes along the line as long as that gets nearer, so it never jumps to rope passing close by.
        for (const way of [-1, 1]) {
          for (let k = near + way; k >= 0 && k <= last; k += way) {
            const away = awayFrom(z, i, home, k);
            if (away >= least) break;
            [near, least] = [k, away];
          }
        }
        const isBefore =
          near > 0 &&
          (near === last || awayFrom(z, i, home, near - 1) < awayFrom(z, i, home, near + 1));
        const from = isBefore ? near - 1 : near;
        homes[i] = from + nearestOn(z, i, home, from, SPOT);
        let away = 0;
        for (let axis = 0; axis < 3; axis++) {
          away += ((SPOT[axis] as number) - (z[i * 3 + axis] as number)) ** 2;
        }
        const by = Math.min(1, (KEEP_FAR * thickness) / (Math.sqrt(away) || 1));
        // Its partner strand may pull it as well.
        const other = ties[i] as number;
        const sum = other + KEEP;
        for (let axis = 0; axis < 3; axis++) {
          const at = z[i * 3 + axis] as number;
          const to = at + ((SPOT[axis] as number) - at) * by;
          const k = i * 3 + axis;
          tiedTo[k] = ((tiedTo[k] as number) * other + to * KEEP) / sum;
        }
        ties[i] = sum;
      }
    }
  }

  /** Holds the point of a strand that is nearest to a place, or lets go of everything held. */
  hold(strand: number, place: readonly [number, number, number]): void {
    const { first, count } = this.strands[strand] as Strand;
    let best = first;
    let least = Number.POSITIVE_INFINITY;
    for (let i = first; i < first + count; i++) {
      let sum = 0;
      for (let axis = 0; axis < 3; axis++) {
        const away = (this.z[i * 3 + axis] as number) - (place[axis] as number);
        sum += away * away;
      }
      if (sum < least) [least, best] = [sum, i];
    }
    this.stays[best] = HELD;
    this.wakeAll();
    this.prepare(this.total);
  }

  /** Moves a point that stays, by its number among all points. */
  put(point: number, x: number, y: number, z: number): void {
    this.z[point * 3] = x;
    this.z[point * 3 + 1] = y;
    this.z[point * 3 + 2] = z;
    this.wake(this.strands[this.strandOf[point] as number] as Strand);
  }

  /** Moves the last point of a strand, which always stays. */
  putEnd(strand: number, x: number, y: number, z: number): void {
    const { first, count } = this.strands[strand] as Strand;
    this.put(first + count - 1, x, y, z);
  }

  /** How much longer a strand with limited length could get, in centimetres. */
  spare(strand: number): number {
    const { first, count, limit = Number.POSITIVE_INFINITY } = this.strands[strand] as Strand;
    return limit - lengthOf(this.z, first, count);
  }

  release(): void {
    this.stays.fill(0);
    this.wakeAll();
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
        if (last >= 0 && i - last <= gap) for (let k = last; k < i; k++) stays[k] = LOCKED;
        stays[i] = LOCKED;
        last = i;
      }
      for (let i = first; i < first + count; i++) if (stays[i]) locked++;
    }
    this.wakeAll();
    this.prepare(this.total);
    return locked;
  }

  /**
   * Forgets how firmly each point held on to its place. Rope that got stuck often comes loose then.
   * What contacts push stays, as strands would be pressed into each other without it.
   */
  loosen(): void {
    this.wakeAll();
    this.went.fill(0);
    this.grips.fill(this.options.grip / 3);
  }

  points(strand: number): Float64Array {
    const { first, count } = this.strands[strand] as Strand;
    return this.z.slice(first * 3, (first + count) * 3);
  }

  /** Which points of a strand stay where they are. */
  staying(strand: number): Uint8Array {
    const { first, count } = this.strands[strand] as Strand;
    return this.stays.slice(first, first + count);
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
    if (!this.keepsPoints) this.dropPoints();
    do {
      if (this.hasMovedOn()) this.findPairs();
      this.measure();
    } while (this.wakeTouched());
    if (this.rounds % STILL_ROUNDS === 0) this.letRest();
    this.pull(most);
    this.separate();
    this.move(most);
    if (this.rounds++ % this.options.slides === 0) this.slide();
  }

  /**
   * Lets strands of limited length rest that have not moved for a while, unless they touch one that
   * moves. Nothing changes for them until then, as rope at rest stays as it is.
   */
  private letRest() {
    const { strands, strandOf, active, pairs, apart } = this;
    if (this.order) return;
    const resting = strands.map(
      ({ rests, still, limit }) => rests || (limit !== undefined && still >= STILL_ROUNDS),
    );
    let changed = true;
    while (changed) {
      changed = false;
      const wakeBy = (a: number, b: number, canMove: () => boolean) => {
        if (!resting[a] || resting[b] || strands[b]?.fixed || !canMove()) return;
        resting[a] = false;
        changed = true;
      };
      for (let n = 0; n < this.activeCount; n++) {
        const a = strandOf[active[n * 2] as number] as number;
        const b = strandOf[active[n * 2 + 1] as number] as number;
        wakeBy(a, b, () => this.canPush(n, 0));
        wakeBy(b, a, () => this.canPush(n, 1));
      }
      strands.forEach(({ partner }, a) => {
        const b = strands.findIndex(({ name }) => name === partner);
        if (b >= 0) wakeBy(a, b, () => true);
      });
    }
    if (strands.every(({ rests }, i) => rests === resting[i])) return;
    strands.forEach((strand, i) => {
      strand.rests = resting[i] as boolean;
    });
    // Pairs that rest are not looked at any more. All of them are found again when one wakes.
    const rests = (i: number) => {
      const { rests, fixed } = strands[strandOf[i] as number] as Strand;
      return rests || fixed;
    };
    let kept = 0;
    for (let p = 0; p < this.pairCount; p++) {
      const i = pairs[p * 2] as number;
      const j = pairs[p * 2 + 1] as number;
      if (rests(i) && rests(j)) continue;
      pairs[kept * 2] = i;
      pairs[kept * 2 + 1] = j;
      apart[kept++] = apart[p] as number;
    }
    this.pairCount = kept;
    this.measure();
  }

  /** How many strands rest now. */
  get resting(): number {
    return this.strands.filter(({ rests }) => rests).length;
  }

  /** Wakes strands that rest and are touched now. Returns whether pairs have to be found again. */
  private wakeTouched(): boolean {
    const { strands, strandOf, active } = this;
    let isWoken = false;
    for (const n of this.besideRest) {
      for (const side of [0, 1] as const) {
        const strand = strands[strandOf[active[n * 2 + side] as number] as number] as Strand;
        if (!strand.rests || !this.canPush(n, side)) continue;
        this.wake(strand);
        isWoken = true;
      }
    }
    return isWoken;
  }

  /**
   * Whether a contact can move its first or its second piece. Sections of a rope that meet in a knot
   * always touch there, but only with their ends, which stay.
   */
  private canPush(n: number, side: 0 | 1): boolean {
    const { z, active, contact, free } = this;
    const i = active[n * 2] as number;
    const j = active[n * 2 + 1] as number;
    const c = n * 6;
    const s = contact[c + 3] as number;
    const t = contact[c + 4] as number;
    const [piece, at] = side === 0 ? [i, s] : [j, t];
    const share = (1 - at) * (free[piece] as number) + at * (free[piece + 1] as number);
    if (share < HARDLY) return false;
    let gap = 0;
    for (let axis = 0; axis < 3; axis++) {
      const a = z[i * 3 + axis] as number;
      const b = z[j * 3 + axis] as number;
      const x = a + ((z[i * 3 + 3 + axis] as number) - a) * s;
      const y = b + ((z[j * 3 + 3 + axis] as number) - b) * t;
      gap += (x - y) * (x - y);
    }
    const least = TOUCHING * (contact[c + 5] as number);
    return gap < least * least;
  }

  private wake(strand: Strand) {
    strand.still = 0;
    if (!strand.rests) return;
    strand.rests = false;
    this.searched = new Float64Array(0);
    const partner = this.strands.find(({ name }) => name === strand.partner);
    if (partner) this.wake(partner);
  }

  private wakeAll() {
    for (const strand of this.strands) this.wake(strand);
  }

  /** Rope laid thinner than it is gets thicker, slowly enough for strands to make room. */
  private grow() {
    if (this.growing === 0) return;
    const part = 1 / this.growing;
    for (const strand of this.strands) {
      strand.thickness += (strand.fullThickness - strand.thickness) * part;
    }
    const { z, goals, free, total } = this;
    for (let i = 0; i < total; i++) {
      if (free[i]) continue;
      for (let k = i * 3; k < i * 3 + 3; k++) {
        z[k] = (z[k] as number) + ((goals[k] as number) - (z[k] as number)) * part;
      }
    }
    // The own rope next to a point gets longer too, which must not be among the pairs.
    if (this.growing-- % SEARCH_GROWING === 0) this.searched = new Float64Array(0);
  }

  /** Whether all strands have their full thickness. */
  get grown(): boolean {
    return this.growing === 0;
  }

  /** Spreads the points of each strand evenly along it, as if rope ran without friction. */
  private slide() {
    const { z, homes, before: old } = this;
    for (const { first, count, rests, strand } of this.stretches) {
      if (rests || strand.rests) continue;
      const places = strand.home && homes.slice(first, first + count);
      const each = lengthOf(z, first, count) / (count - 1);
      for (let k = 0; k < count * 3; k++) old[k] = z[first * 3 + k] as number;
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
        if (places) {
          const from = places[i] as number;
          homes[first + n] = from + ((places[i + 1] as number) - from) * t;
        }
      }
    }
  }

  /** Each strand gets as short as it can, held back by where it is and by what pushes it. */
  private pull(most: number) {
    const { z, push, wish, holds, touched, grips, ties, tiedTo } = this;
    // Single strands have no partner that sets these.
    this.ties.fill(0);
    this.keepTogether();
    this.keepToLine();
    const { stiffness, hold } = this.options;
    wish.set(z);
    for (const stretch of this.stretches) {
      const { first, count, factor, limit } = stretch;
      // Rope that grows keeps its length. It would get too short where it is too thin to stop itself.
      const { home } = stretch.strand;
      if (stretch.strand.rests) continue;
      if (stretch.rests || (this.growing > 0 && limit === undefined && !home)) continue;
      if (limit !== undefined) {
        // Pulls harder as long as it is too long, and less when it has rope to spare.
        // Rope that stays counts as well.
        const over = lengthOf(z, stretch.strand.first, stretch.strand.count) / limit - 1;
        const least = home ? 0 : LEAST_PULL;
        stretch.pull = Math.min(MOST_PULL, Math.max(least, stretch.pull + over * PULL_CHANGE));
        this.pulls[first] = stretch.pull;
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
      factorise(factor, holds, ties, first, stiffness, stretch.pull);
      const ropes = { z, push, wish, holds, ties, tiedTo };
      solve(factor, ropes, first, count, stiffness, stretch.pull);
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
    const { z, pairs, apart, active, contact, room, strandOf, strands, pairCount, order } = this;
    const widest = this.margin / this.options.margin;
    room.fill(widest);
    this.knotted.fill(0);
    this.activeCount = 0;
    this.besideRest.length = 0;
    // Pieces that cannot have come near enough yet neither push each other nor limit any movement.
    let far = widest;
    for (const { thickness } of strands) far = Math.max(far, CLOSE * thickness);
    far += 2 * this.strayed + ROUNDING;
    for (let p = 0; p < pairCount; p++) {
      if ((apart[p] as number) > far && !order) continue;
      const i = pairs[p * 2] as number;
      const j = pairs[p * 2 + 1] as number;
      // Written over by the next pair, unless this one is close enough to stay.
      const n = this.activeCount;
      const c = n * 6;
      nearest(z, i, j, contact, c);
      const distance = contact[c + 5] as number;
      if (order && this.partInOrder(i, j)) continue;
      // Strands through each other have no side to keep to, and have to be free to leave.
      const near = distance < SAME_PLACE ? Number.POSITIVE_INFINITY : distance;
      if (near < (room[i] as number)) room[i] = near;
      if (near < (room[i + 1] as number)) room[i + 1] = near;
      if (near < (room[j] as number)) room[j] = near;
      if (near < (room[j + 1] as number)) room[j + 1] = near;
      const a = strands[strandOf[i] as number] as Strand;
      const b = strands[strandOf[j] as number] as Strand;
      const touching = (a.thickness + b.thickness) / 2;
      if (distance < touching * 1.1) this.markKnot(i, j);
      if (distance >= touching * CLOSE) continue;
      if (a.rests || b.rests) this.besideRest.push(n);
      contact[c + 5] = touching;
      active[n * 2] = i;
      active[n * 2 + 1] = j;
      this.activeCount++;
    }
  }

  /** Lets two pieces part upwards, or not at all. Returns false when they part the shortest way. */
  private partInOrder(i: number, j: number): boolean {
    const { z, contact, strands, strandOf, part } = this;
    const c = this.activeCount * 6;
    if (!part || !this.order) return false;
    const n = part.normal({
      x: z[i * 3] as number,
      y: z[i * 3 + 1] as number,
      z: z[i * 3 + 2] as number,
    });
    const distance = contact[c + 5] as number;
    const up =
      (contact[c] as number) * n.x +
      (contact[c + 1] as number) * n.y +
      (contact[c + 2] as number) * n.z;
    const touching =
      ((strands[strandOf[i] as number] as Strand).thickness +
        (strands[strandOf[j] as number] as Strand).thickness) /
      2;
    const way = this.order(i, j, up, distance / touching);
    if (way === 'apart') return false;
    if (way === 'pass') return true;
    const beside = distance * distance * Math.max(0, 1 - up * up);
    if (beside >= touching * touching) return true;
    const sign = way === 'over' ? 1 : -1;
    contact[c] = n.x * sign;
    contact[c + 1] = n.y * sign;
    contact[c + 2] = n.z * sign;
    contact[c + 5] = Math.sqrt(touching * touching - beside);
    this.active[this.activeCount * 2] = i;
    this.active[this.activeCount * 2 + 1] = j;
    this.activeCount++;
    return true;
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
    const { wish, push, active, activeCount, contact, looked, changed, outside, free, part } = this;
    // Wished places include what contacts pushed before, so a rope at rest stays at rest.
    for (const { first, count, rests } of this.strands) {
      if (rests) continue;
      for (let k = first * 3; k < (first + count) * 3; k++) {
        wish[k] = (wish[k] as number) + (push[k] as number);
      }
    }
    const { before } = this;
    before.set(wish);
    // Most contacts do not push. Those are only looked at again once one of their pieces has moved.
    looked.fill(-1, 0, activeCount);
    outside.fill(-1);
    changed.fill(0);
    this.looks = 0;
    const at = { x: 0, y: 0, z: 0 };
    for (let pass = 0; pass < this.options.passes; pass++) {
      this.limitBends();
      const back = pass % 2 === 1;
      for (let n = 0; n < activeCount; n++) {
        const p = back ? activeCount - 1 - n : n;
        const first = active[p * 2] as number;
        const second = active[p * 2 + 1] as number;
        const last = looked[p] as number;
        if ((changed[first] as number) <= last && (changed[second] as number) <= last) continue;
        looked[p] = this.looks;
        const i = first * 3;
        const j = second * 3;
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
        const a = (1 - s) * (free[first] as number);
        const b = s * (free[first + 1] as number);
        const d = (1 - t) * (free[second] as number);
        const e = t * (free[second + 1] as number);
        const weight = a * (1 - s) + b * s + d * (1 - t) + e * t;
        if (weight < 1e-9) continue;
        const by = depth / weight;
        shift(wish, i, x, y, w, a * by);
        shift(wish, i + 3, x, y, w, b * by);
        shift(wish, j, x, y, w, -d * by);
        shift(wish, j + 3, x, y, w, -e * by);
        this.looks++;
        this.markMoved(first);
        this.markMoved(first + 1);
        this.markMoved(second);
        this.markMoved(second + 1);
      }
      this.looks++;
      if (part) {
        for (const { first, count, strand } of this.stretches) {
          const { thickness, rests } = strand;
          if (rests) continue;
          for (let i = first + 1; i < first + count - 1; i++) {
            if ((changed[i] as number) <= (outside[i] as number)) continue;
            outside[i] = this.looks;
            at.x = wish[i * 3] as number;
            at.y = wish[i * 3 + 1] as number;
            at.z = wish[i * 3 + 2] as number;
            const depth = thickness / 2 - part.distance(at);
            if (depth <= 0) continue;
            const out = part.normal(at);
            this.looks++;
            shift(wish, i * 3, out.x, out.y, out.z, depth);
            this.markMoved(i);
          }
        }
      }
      this.looks++;
    }
    for (const { first, count, rests } of this.strands) {
      if (rests) continue;
      for (let i = first; i < first + count; i++) {
        let sum = 0;
        for (let k = i * 3; k < i * 3 + 3; k++) {
          push[k] = ((before[k] as number) - (wish[k] as number)) * this.options.memory;
          sum += (push[k] as number) * (push[k] as number);
        }
        this.touched[i] = sum > 1e-10 ? 1 : (this.touched[i] as number) * 0.8;
      }
    }
  }

  /** Notes that the wished place of a point changed, for the pieces on both sides of it. */
  private markMoved(point: number) {
    this.changed[point] = this.looks;
    if (point > 0) this.changed[point - 1] = this.looks;
  }

  /** Keeps places on both sides of a bend as far apart as on a circle of the smallest radius. */
  private limitBends() {
    const { wish, free } = this;
    for (const { first, count, strand } of this.stretches) {
      if (strand.rests) continue;
      const { thickness } = strand;
      const spacing = lengthOf(this.z, first, count) / (count - 1);
      const reach = Math.max(1, Math.round((this.options.bend * thickness) / spacing));
      const half = (reach * spacing) / (this.options.bend * thickness);
      // The chord of an arc, with a series instead of a sine.
      const h2 = half * half;
      const sine = half * (1 - (h2 / 6) * (1 - (h2 / 20) * (1 - h2 / 42)));
      const least = 2 * this.options.bend * thickness * sine;
      // A hand can bend rope sharply right where it holds it, and where rope that stays begins.
      const more = this.order ? 2 * reach - 1 : 0;
      const start = Math.max(strand.first, first - more);
      const end = Math.min(strand.first + strand.count, first + count + more);
      for (let i = start; i + 2 * reach < end; i++) {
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
        const back = -Math.min(0.25, by) * (this.order ? (free[i + reach] as number) : 1);
        shift(wish, m, mx, my, mz, back);
        this.markMoved(i);
        this.markMoved(i + reach);
        this.markMoved(i + 2 * reach);
      }
    }
  }

  /** Goes towards the wished places, but never so far that two strands could get through each other. */
  private move(most: number) {
    const { z, wish, room, free } = this;
    let furthest = 0;
    for (const strand of this.strands) {
      if (strand.rests || strand.fixed) continue;
      const { first, count, thickness } = strand;
      let own = 0;
      for (let i = first; i < first + count; i++) {
        if (!free[i]) continue;
        const k = i * 3;
        const x = (wish[k] as number) - (z[k] as number);
        const y = (wish[k + 1] as number) - (z[k + 1] as number);
        const w = (wish[k + 2] as number) - (z[k + 2] as number);
        const distance = Math.sqrt(x * x + y * y + w * w);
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
        own = Math.max(own, distance * by);
      }
      strand.still = own > STILL || this.growing > 0 ? 0 : strand.still + 1;
      furthest = Math.max(furthest, own);
    }
    this.moved = furthest;
  }

  /**
   * Whether points could be near others now that are not among the pairs. Points that only moved
   * along the rope count as well.
   */
  private hasMovedOn(): boolean {
    const { z, searched, total } = this;
    if (searched.length === 0) return true;
    let most = 0;
    for (let k = 0; k < total * 3; k += 3) {
      const x = (z[k] as number) - (searched[k] as number);
      const y = (z[k + 1] as number) - (searched[k + 1] as number);
      const w = (z[k + 2] as number) - (searched[k + 2] as number);
      most = Math.max(most, x * x + y * y + w * w);
    }
    this.strayed = Math.sqrt(most);
    return most > (this.margin * this.margin) / 4;
  }

  /** Lists all pieces close enough to touch before the next search. */
  private findPairs() {
    this.searches++;
    this.searched = this.z.slice(0, this.total * 3);
    this.strayed = 0;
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
    let size = 1;
    while (size < total * 2) size *= 2;
    const heads = new Int32Array(size).fill(-1);
    const next = new Int32Array(total);
    const passed = new Float64Array(total);
    const place = (k: number) => Math.floor(((z[k] as number) + (z[k + 3] as number)) / 2 / cell);
    const hash = (x: number, y: number, w: number) =>
      ((x * 73856093) ^ (y * 19349663) ^ (w * 83492791)) & (size - 1);
    this.pairCount = 0;
    if (this.order) {
      // Only the rope in the hand moves, so the rest needs no look around.
      for (const { first, count } of strands) {
        let behind = 0;
        for (let i = first; i < first + count - 1; i++) {
          passed[i] = behind;
          passed[i + 1] = behind += distanceOf(z, i, i + 1);
          if (this.canMove(i)) continue;
          const h = hash(place(i * 3), place(i * 3 + 1), place(i * 3 + 2));
          next[i] = heads[h] as number;
          heads[h] = i;
        }
      }
    }
    // Rope that rests is not among the pairs of others that rest. So it is only listed.
    for (const { first, count, rests } of strands) {
      if (!rests) continue;
      for (let i = first; i < first + count - 1; i++) {
        const h = hash(place(i * 3), place(i * 3 + 1), place(i * 3 + 2));
        next[i] = heads[h] as number;
        heads[h] = i;
      }
    }
    for (const strand of strands) {
      if (strand.rests || (this.order && strand.fixed)) continue;
      const { first, count, thickness, fixed } = strand;
      const bend = SAME_BEND * thickness;
      let behind = 0;
      let around = 0;
      let [atX, atY, atW] = [Number.NaN, Number.NaN, Number.NaN];
      for (let i = first; i < first + count - 1; i++) {
        passed[i] = behind;
        behind += distanceOf(z, i, i + 1);
        if (this.order && !this.canMove(i)) continue;
        const x = place(i * 3);
        const y = place(i * 3 + 1);
        const w = place(i * 3 + 2);
        // Rope is searched thousands of times here, so nothing is made anew for a single pair.
        const a = i * 3;
        const mx = (z[a] as number) + (z[a + 3] as number);
        const my = (z[a + 1] as number) + (z[a + 4] as number);
        const mw = (z[a + 2] as number) + (z[a + 5] as number);
        // Pieces next to each other are often in the same cell, and have the same cells around them.
        if (x !== atX || y !== atY || w !== atW) {
          [atX, atY, atW] = [x, y, w];
          around = 0;
          for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
              for (let dw = -1; dw <= 1; dw++) {
                const h = hash(x + dx, y + dy, w + dw);
                // Two cells can share a list, which must be gone through only once.
                let n = 0;
                while (n < around && AROUND[n] !== h) n++;
                if (n === around) AROUND[around++] = h;
              }
            }
          }
        }
        for (let c = 0; c < around; c++) {
          const h = AROUND[c] as number;
          for (let j = heads[h] as number; j >= 0; j = next[j] as number) {
            const s = strandOf[j] as number;
            const own = s === strandOf[i];
            if (own && (passed[i] as number) - (passed[j + 1] as number) < bend) {
              // Rope that stays is listed first, also where it comes after this piece.
              const isAfter = this.order !== undefined && j > i;
              if (!isAfter || (passed[j] as number) - (passed[i + 1] as number) < bend) continue;
            }
            const { fixed: isFixed, rests } = strands[s] as Strand;
            if (fixed && (isFixed || rests)) continue;
            // Most are too far away, which the middles of both pieces show already.
            const b = j * 3;
            const fx = mx - (z[b] as number) - (z[b + 3] as number);
            const fy = my - (z[b + 1] as number) - (z[b + 4] as number);
            const fw = mw - (z[b + 2] as number) - (z[b + 5] as number);
            if (fx * fx + fy * fy + fw * fw > 4 * cell * cell) continue;
            nearest(z, i, j, SCRATCH, 0);
            const touching = (thickness + (strands[s] as Strand).thickness) / 2;
            if ((SCRATCH[5] as number) >= touching + 2 * this.margin) continue;
            if (!isIgnored(strands[s] as Strand, strand)) this.addPair(i, j, SCRATCH[5] as number);
          }
        }
        const h = hash(x, y, w);
        next[i] = heads[h] as number;
        heads[h] = i;
      }
    }
  }

  private canMove(i: number): boolean {
    return this.free[i] === 1 || this.free[i + 1] === 1;
  }

  private addPair(i: number, j: number, apart: number) {
    const p = this.pairCount;
    if (p === this.apart.length) {
      const [pairs, distances] = [new Int32Array(p * 4), new Float64Array(p * 2)];
      pairs.set(this.pairs);
      distances.set(this.apart);
      this.pairs = pairs;
      this.apart = distances;
      this.active = new Int32Array(p * 4);
      this.looked = new Int32Array(p * 2);
      this.contact = new Float64Array(p * 2 * 6);
    }
    this.pairs[p * 2] = i;
    this.pairs[p * 2 + 1] = j;
    this.apart[p] = apart;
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
        this.homes[to] = this.homes[i] as number;
        this.touched[to] = this.touched[i] as number;
        this.grips[to] = this.grips[i] as number;
        this.pulls[to] = this.pulls[i] as number;
        for (let axis = 0; axis < 3; axis++) {
          this.z[to * 3 + axis] = this.z[i * 3 + axis] as number;
          this.goals[to * 3 + axis] = this.goals[i * 3 + axis] as number;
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
const SPOT = new Float64Array(3);
/** The lists of pieces in one cell and those around it. */
const AROUND = new Int32Array(27);

/** A place on a smooth curve through the points, after point `i`. Straight lines would cut corners. */
export function curve(
  z: Float64Array,
  count: number,
  i: number,
  t: number,
  out: Float64Array,
  o: number,
) {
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

/** The square of the distance from a point to one of another line. */
function awayFrom(z: ArrayLike<number>, i: number, line: ArrayLike<number>, k: number): number {
  const x = (z[i * 3] as number) - (line[k * 3] as number);
  const y = (z[i * 3 + 1] as number) - (line[k * 3 + 1] as number);
  const w = (z[i * 3 + 2] as number) - (line[k * 3 + 2] as number);
  return x * x + y * y + w * w;
}

/** Writes the place nearest to a point on one piece of another line, and returns it from 0 to 1. */
function nearestOn(
  z: ArrayLike<number>,
  i: number,
  line: ArrayLike<number>,
  piece: number,
  out: Float64Array,
): number {
  let along = 0;
  let size = 0;
  for (let k = piece * 3; k < piece * 3 + 3; k++) {
    const by = (line[k + 3] as number) - (line[k] as number);
    along += ((z[i * 3 + k - piece * 3] as number) - (line[k] as number)) * by;
    size += by * by;
  }
  const t = size > 0 ? clamp(along / size) : 0;
  for (let axis = 0; axis < 3; axis++) {
    const from = line[piece * 3 + axis] as number;
    out[axis] = from + ((line[piece * 3 + 3 + axis] as number) - from) * t;
  }
  return t;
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

/** The same line with another number of evenly spaced points, on a smooth curve through them. */
export function resample(points: Float64Array, pieces: number): Float64Array {
  const count = points.length / 3;
  const each = lengthOf(points, 0, count) / pieces;
  const out = new Float64Array((pieces + 1) * 3);
  let i = 0;
  let passed = 0;
  let piece = distanceOf(points, 0, 1);
  for (let n = 1; n < pieces; n++) {
    const at = n * each;
    while (i < count - 2 && passed + piece < at) {
      passed += piece;
      i++;
      piece = distanceOf(points, i, i + 1);
    }
    curve(points, count, i, piece > 0 ? Math.min(1, (at - passed) / piece) : 0, out, n * 3);
  }
  out.set(points.subarray(0, 3));
  out.set(points.subarray(count * 3 - 3), pieces * 3);
  return out;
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
export function nearest(z: Float64Array, i: number, j: number, out: Float64Array, o: number) {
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
  if (distance < SAME_PLACE) {
    across(ax, ay, az, bx, by, bz, out, o);
  } else {
    const by1 = 1 / distance;
    out[o] = x * by1;
    out[o + 1] = y * by1;
    out[o + 2] = w * by1;
  }
  out[o + 3] = s;
  out[o + 4] = t;
  out[o + 5] = distance;
}

/** A direction across both pieces, or across the first when they run the same way. */
function across(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  out: Float64Array,
  o: number,
) {
  let x = ay * bz - az * by;
  let y = az * bx - ax * bz;
  let z = ax * by - ay * bx;
  if (
    x * x + y * y + z * z <=
    1e-12 * (ax * ax + ay * ay + az * az) * (bx * bx + by * by + bz * bz)
  ) {
    // Across the first piece and the axis it is least along.
    const sideways = Math.abs(ax) <= Math.abs(ay);
    x = sideways ? 0 : -az;
    y = sideways ? az : 0;
    z = sideways ? -ay : ax;
  }
  const by1 = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
  out[o] = x * by1;
  out[o + 1] = y * by1;
  out[o + 2] = z * by1;
}

function clamp(value: number): number {
  return value > 0 ? Math.min(value, 1) : 0;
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
  ties: Float64Array,
  first: number,
  stiffness: number,
  pull: number,
) {
  const n = main.length;
  for (let i = 0; i < n; i++) {
    // The ends only hold places, not directions.
    const edges = (i === 0 ? 1 : 0) + (i === n - 1 ? 1 : 0);
    const own = (holds[first + 1 + i] as number) + (ties[first + 1 + i] as number);
    let d = own + 2 * pull + stiffness * (6 - edges);
    let e = i + 1 < n ? -pull - 4 * stiffness : 0;
    const f = i + 2 < n ? stiffness : 0;
    if (i >= 1) {
      d -= (one[i - 1] as number) * (one[i - 1] as number) * (main[i - 1] as number);
      e -= (one[i - 1] as number) * (two[i - 1] as number) * (main[i - 1] as number);
    }
    if (i >= 2) d -= (two[i - 2] as number) * (two[i - 2] as number) * (main[i - 2] as number);
    main[i] = d;
    one[i] = e / d;
    two[i] = f / d;
  }
}

/** What acts on each point: where it is, what pushed it, and what holds it or pulls it aside. */
interface Forces {
  readonly z: Float64Array;
  readonly push: Float64Array;
  readonly wish: Float64Array;
  readonly holds: Float64Array;
  readonly ties: Float64Array;
  readonly tiedTo: Float64Array;
}

/** Finds the wished places of one strand. Its ends stay. */
function solve(
  { main, one, two }: Factor,
  { z, push, wish, holds, ties, tiedTo }: Forces,
  first: number,
  count: number,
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
      value += (ties[first + 1 + i] as number) * (tiedTo[k] as number);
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
