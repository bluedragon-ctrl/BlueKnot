/**
 * Dragging the end of a tightened rope, while a rope that it is hooked on can still give way.
 *
 * The end follows the hand in 3D, and the rope keeps its length, so the other ropes have to open.
 * Once they are stretched, or the end comes to another rope, more rope is laid instead.
 */
import type { SurfacePosition, Vec3 } from '../model/geometry.ts';
import type { Opening } from '../model/network.ts';
import { type RopeSpec, ropeWidth } from '../model/tie.ts';
import { cross, length, subtract } from '../shapes/vector.ts';
import { type LiftInput, type Lowered, liftRopes, lowerRopes, meetings, middle } from './lift3d.ts';
import { lastPinned, looseRope, withLooseRope } from './looseRopes.ts';
import { currentOpenings } from './openings.ts';
import { lengthOf, Ropes } from './ropes3d.ts';
import { between, distanceBetween } from './route.ts';

/** Furthest the end moves in one round, in centimetres, and furthest any other point does. */
const FOLLOW = 0.4;
const FURTHEST = 0.2;
/** Rope sections with less than this to spare are stretched, in centimetres. */
const STRETCHED = 0.1;
/** The ropes have followed when the rope is no more than this too long, in centimetres. */
const SLACK = 0.05;
/** The end waits while the rope is this much too long, in centimetres... */
const TAUT = 1;
/** ...and nothing gives way any more when it waited for so many rounds. */
const STUCK = 150;
/** The end looks this far ahead for other ropes, in centimetres beyond the width of the rope. */
const AHEAD = 0.5;
/** Rope this far behind the end shows whether it goes back, in centimetres, and when it did. */
const BEHIND = 3;
const BACK = 2;
/** Rounds after the end stopped, in which its strands move apart again. */
const SETTLING = 10;
/** How quickly an end that lay on something comes down to the surface. */
const DOWN = 0.1;
/** Other browsers may place points differently by less than this, in centimetres. */
const ROUNDING = 1e-9;

/** Where the hand was, and for how many rounds the ropes followed it there. */
export interface HandPlace {
  readonly to: SurfacePosition;
  readonly rounds: number;
}

export interface EndPull {
  /** Where the end is now. */
  readonly end: SurfacePosition;
  /** Nothing can give way any more, so more rope has to be laid. */
  readonly stretched: boolean;
  /** Whether another rope is in the way there. */
  isBlocked(to: SurfacePosition): boolean;
  /** Follows the hand for at most so many rounds, and returns how many it needed. */
  follow(to: SurfacePosition, most: number): number;
  lower(): Lowered;
}

/** Nothing if dragging the end cannot pull anything. */
export function createEndPull(input: LiftInput): EndPull | undefined {
  const { network, part, rope } = input;
  const old = looseRope(network, rope);
  const { path } = old.route;
  // Sections without slack are stretched anyway, so they say nothing.
  const hooked = currentOpenings(network).filter(
    (o) =>
      o.until > 0 &&
      network.sections.some(
        (s) => s.rope === o.rope && s.from === o.between[0] && s.to === o.between[1] && s.slack > 0,
      ),
  );
  const isKnown = path.every((_, i) => old.space?.[i + 1]);
  // A pin behind the hook holds the rope there.
  const pinned = lastPinned(old.pins);
  const isHeld = (o: Opening) => old.crossings.some((c) => c.rope === o.rope && c.at > pinned);
  if (!isKnown || !hooked.some(isHeld)) return undefined;

  const lifted = liftRopes(input);
  const { loose, pieces } = lifted;
  const firm = lastPinned(lifted.pins);
  // It does not stretch, and stays where a pin holds it. Tightening would take slack out as well.
  const inputs = lifted.strands.map((input, i) =>
    i < loose
      ? {
          ...input,
          limit: lengthOf(input.points as Float64Array, 0, input.points.length / 3),
          stays: input.stays?.map((stays, at) => (at <= firm ? 1 : stays)) ?? new Uint8Array(0),
        }
      : input,
  );
  const ropes = new Ropes(inputs, part);
  let last = path.length - 1;
  while (
    last > 0 &&
    distanceBetween(part, path[last] as SurfacePosition, path.at(-1) as SurfacePosition) < BEHIND
  )
    last--;
  const behind = path[last] as SurfacePosition;
  const giving = pieces.flatMap((piece, i) => {
    const { from, to } = piece.section;
    const isHooked = hooked.some(
      (o) => o.rope === piece.rope && o.between[0] === from && o.between[1] === to,
    );
    return isHooked ? [loose + i] : [];
  });
  /** Going back this far along the rope picks it up again. */
  const isBack = (to: SurfacePosition) => distanceBetween(part, to, behind) < BACK;
  const isStretched = () => giving.some((i) => ropes.spare(i) < STRETCHED);
  if (!ropes.grown || isStretched()) return undefined;

  const width = ropeWidth(network.ropes.get(rope) as RopeSpec);
  const { thickness } = network.ropes.get(rope) as RopeSpec;
  const strands = Array.from({ length: loose }, (_, k) => k);
  const longer = () => Math.max(...strands.map((k) => -ropes.spare(k)));
  let end = path.at(-1) as SurfacePosition;

  /** The middle of the strands this far before the end, in centimetres. */
  const before = (distance: number): Vec3 => {
    const sum = { x: 0, y: 0, z: 0 };
    for (const k of strands) {
      const points = ropes.points(k);
      let at = points.length / 3 - 1;
      for (let passed = 0; at > 0 && passed < distance; at--) passed += lengthOf(points, at - 1, 2);
      sum.x += (points[at * 3] as number) / loose;
      sum.y += (points[at * 3 + 1] as number) / loose;
      sum.z += (points[at * 3 + 2] as number) / loose;
    }
    return sum;
  };
  /**
   * Directions away from the surface, across the rope, and along it. They turn as the rope swings
   * round, or the strands of a doubled one would come to lie behind each other.
   */
  const axesAt = (place: SurfacePosition) => {
    const point = part.toPoint(place);
    const out = part.normal(point);
    const side = cross(out, subtract(point, before(width + 1)));
    const size = length(side) || 1;
    const across = { x: side.x / size, y: side.y / size, z: side.z / size };
    return { point, axes: [out, across, cross(across, out)] as const };
  };
  /** Where the end of each strand is, seen from the end of the rope. */
  const offsets = strands.map((k) => {
    const { point, axes } = axesAt(end);
    const own = ropes.points(k).slice(-3) as unknown as [number, number, number];
    const from = { x: own[0] - point.x, y: own[1] - point.y, z: own[2] - point.z };
    return axes.map((a) => a.x * from.x + a.y * from.y + a.z * from.z) as [number, number, number];
  });

  let waited = 0;
  let settling = 0;
  const step = (to: SurfacePosition) => {
    const away = distanceBetween(part, end, to);
    const isTaut = longer() > TAUT;
    waited = isTaut ? waited + 1 : 0;
    settling--;
    if (away > 0 && !isTaut) {
      settling = SETTLING;
      end = away <= FOLLOW ? to : between(end, to, FOLLOW / away);
      const { point, axes } = axesAt(end);
      offsets.forEach((offset, k) => {
        offset[0] += (thickness / 2 - offset[0]) * DOWN;
        const at = (axis: keyof Vec3) =>
          Math.round(
            (point[axis] + offset.reduce((sum, by, i) => sum + by * (axes[i] as Vec3)[axis], 0)) /
              ROUNDING,
          ) * ROUNDING;
        ropes.putEnd(k, at('x'), at('y'), at('z'));
      });
    }
    ropes.round(FURTHEST);
  };

  const lines: Float64Array[] = lifted.strands.flatMap(({ fixed, points }) =>
    fixed ? [points as Float64Array] : [],
  );

  return {
    get end() {
      return end;
    },
    get stretched() {
      return isStretched() || waited > STUCK;
    },
    isBlocked(to) {
      const away = distanceBetween(part, end, to);
      if (away < 1e-6) return false;
      if (isBack(to)) return true;
      const ahead = between(end, to, 1 + (width + AHEAD) / away);
      const way = Float64Array.from(
        [part.toPoint(end), part.toPoint(ahead)].flatMap(({ x, y, z }) => [x, y, z]),
      );
      const own = middle(evenly(strands.map((k) => ropes.points(k))));
      // The last piece of the rope belongs to the end itself.
      let last = own.length / 3;
      while (last > 1 && lengthOf(own, last - 1, own.length / 3 - last + 1) < width + 1) last--;
      const others = pieces.map((_, i) => ropes.points(loose + i));
      return [...lines, ...others, own.slice(0, last * 3)].some(
        (line) => line.length > 3 && meetings(way, line, part, false).length > 0,
      );
    },
    follow(to, most) {
      let rounds = 0;
      while (
        rounds < most &&
        (end.u !== to.u || end.v !== to.v || longer() > SLACK || settling > 0)
      ) {
        step(to);
        rounds++;
      }
      return rounds;
    },
    lower() {
      const moved = withLooseRope(network, rope, {
        ...old,
        route: { ...old.route, path: [...path.slice(0, -1), end] },
      });
      const states = lifted.strands.map((_, i) => ({
        points: ropes.points(i),
        stays: ropes.staying(i),
      }));
      return lowerRopes({ ...input, network: moved }, lifted, states, true);
    },
  };
}

/** Repeats a finished pull. */
export function pullEnd(input: LiftInput, hand: readonly HandPlace[]): Lowered | undefined {
  const pull = createEndPull(input);
  for (const { to, rounds } of hand) pull?.follow(to, rounds);
  return pull?.lower();
}

/** Strands can have different numbers of points. Only whole pairs count here. */
function evenly(strands: readonly Float64Array[]): Float64Array[] {
  const least = Math.min(...strands.map((points) => points.length));
  return strands.map((points) => points.slice(-least));
}
