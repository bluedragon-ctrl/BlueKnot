import type { Vec3 } from '../model/geometry.ts';
import type { Network, Opening } from '../model/network.ts';
import type { RopeSpec } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { bendRadius } from './bend.ts';
import { pathLength, type RopeLine } from './layRopes.ts';
import {
  type ActiveSection,
  findNeighbours,
  isFree,
  keepOrder,
  keepOutside,
  keepSides,
  type Neighbours,
  roundBends,
  straighten,
} from './sections.ts';

/** Furthest a point moves in one round to straighten a rope, in centimetres. */
const MAX_MOVE = 0.3;
/** Hooks and neighbours push this often in a round, as each push can undo a little of another. */
const PUSHES = 5;
/** Halvings when looking for how far ropes can go before one of them is taut. */
const HALVINGS = 12;
/** A section with less rope to spare than this is taut, in centimetres. */
const TAUT = 0.05;

/** Sections lying side by side between the same two nodes. They push each other. */
interface Group {
  readonly from: string;
  readonly to: string;
  readonly sections: readonly (ActiveSection & { readonly rope: string })[];
  readonly neighbours: readonly Neighbours[];
  /** Stretches of rope that cannot get longer than `most`. A held point divides a section. */
  readonly stretches: readonly Stretch[];
  readonly before: ReadonlyMap<Float64Array, Float64Array>;
  /** Set when a crossing would otherwise get lost. */
  stuck: boolean;
}

interface Stretch {
  readonly points: Float64Array;
  readonly first: number;
  readonly last: number;
  readonly most: number;
}

export interface GivingWay {
  /** Lets the section around a hook move, if there is one. `places` are places along the line. */
  hold(line: RopeLine, places: readonly number[]): void;
  /** Whether a point of a line can move now. */
  canMove(points: Float64Array, index: number): boolean;
  /** Starts a round: ropes shorten where nothing holds them open. */
  begin(): void;
  /** Moves a rope sideways at a place, and the rope within `width` of it a little less. */
  push(points: Float64Array, at: number, by: Vec3, amount: number, width: number): void;
  /**
   * Ends a round. `pushHooks` moves held sections out of the way, and they push their neighbours.
   * No section gets longer than its rope.
   */
  finish(pushHooks: () => void): void;
  /** Goes back to the start of the round. The section at this place does not move again. */
  undo(points: Float64Array, at: number): void;
  /** Whether a held section still has rope to spare. */
  canGive(places: readonly { readonly points: Float64Array; readonly at: number }[]): boolean;
  /** Furthest any point moved in this round. */
  moved(): number;
  /** How the sections lie now. `lastPlace` says where the loose rope stops holding a section. */
  openings(lastPlace: (from: string, to: string) => number): Opening[];
}

/**
 * Lets ropes between knots give way to a hook.
 *
 * Only sections with slack move, and only as far as their rope allows. A place the user pulled
 * stays where it is. The given lines are changed.
 */
export function createGivingWay(
  network: Network,
  part: ShapePart,
  lines: readonly RopeLine[],
): GivingWay {
  const groups: Group[] = [];

  const slackOf = (rope: string, from: string, to: string) =>
    network.sections.find((s) => s.rope === rope && s.from === from && s.to === to)?.slack ?? 0;

  const addGroup = (from: string, to: string) => {
    if (groups.some((g) => g.from === from && g.to === to)) return;
    const sections = lines.flatMap((line) => {
      const section = line.sections.find((s) => s.from === from && s.to === to);
      if (!section) return [];
      const pull = network.pulls.find(
        (p) => p.rope === line.rope && p.between[0] === from && p.between[1] === to,
      );
      const count = section.last - section.first;
      const heldIndex = pull
        ? section.first + Math.min(Math.max(Math.round(pull.at * count), 1), count - 1)
        : -1;
      const spec = network.ropes.get(line.rope) as RopeSpec;
      const lift = spec.thickness / 2;
      const radius = bendRadius(spec);
      const pulled = slackOf(line.rope, from, to) > 0;
      return [
        {
          rope: line.rope,
          points: line.points,
          section,
          lift,
          radius,
          pulled,
          heldIndex,
          pinned: true,
        },
      ];
    });
    if (!sections.some((s) => s.pulled)) return;
    const stretches = sections
      .filter((s) => s.pulled)
      .flatMap(({ points, section, heldIndex }) => {
        const { first, last, length } = section;
        const stops = heldIndex < 0 ? [first, last] : [first, heldIndex, last];
        return stops.slice(1).map((end, i): Stretch => {
          const start = stops[i] as number;
          const own = (length * (end - start)) / (last - first);
          // Settling allows a tiny bit more, which must not hold the rope back here.
          const most = Math.max(own, pathLength(points, start, end));
          return { points, first: start, last: end, most };
        });
      });
    groups.push({
      from,
      to,
      sections,
      neighbours: findNeighbours(network, lines, sections),
      stretches,
      before: new Map(sections.map((s) => [s.points, s.points.slice()])),
      stuck: false,
    });
  };

  const groupAt = (points: Float64Array, at: number) =>
    groups.find((g) =>
      g.sections.some(
        (s) => s.points === points && at >= s.section.first && at <= s.section.last && s.pulled,
      ),
    );
  /** Every moving point of a group, as numbers in its points. */
  const eachValue = (
    group: Group,
    visit: (points: Float64Array, i: number, old: number) => void,
  ) => {
    for (const { points, section } of group.sections) {
      const old = group.before.get(points) as Float64Array;
      for (let i = section.first * 3; i < (section.last + 1) * 3; i++) {
        visit(points, i, old[i] as number);
      }
    }
  };

  /** Goes only as far from the start of the round as the rope allows. */
  const limit = (group: Group) => {
    const fits = () =>
      group.stretches.every((s) => pathLength(s.points, s.first, s.last) <= s.most + 1e-9);
    if (fits()) return;
    const wanted: number[] = [];
    eachValue(group, (points, i) => wanted.push(points[i] as number));
    const go = (share: number) => {
      let n = 0;
      eachValue(group, (points, i, old) => {
        points[i] = old + ((wanted[n++] as number) - old) * share;
      });
      for (const section of group.sections) if (section.pulled) keepOutside(section, part);
    };
    let low = 0;
    let high = 1;
    for (let n = 0; n < HALVINGS; n++) {
      const middle = (low + high) / 2;
      go(middle);
      if (fits()) low = middle;
      else high = middle;
    }
    go(low);
  };

  for (const { between } of network.openings ?? []) addGroup(...between);

  return {
    hold({ sections }, places) {
      const section = sections.find((s) => places.every((at) => at >= s.first && at <= s.last));
      if (section) addGroup(section.from, section.to);
    },
    canMove(points, index) {
      return groups.some(
        (g) => !g.stuck && g.sections.some((s) => s.points === points && isFree(s, index)),
      );
    },
    begin() {
      for (const group of groups) {
        for (const [points, copy] of group.before) copy.set(points);
        if (group.stuck) continue;
        for (const s of group.sections) if (s.pulled) straighten(s, part, MAX_MOVE);
      }
    },
    push(points, at, by, amount, width) {
      const group = groupAt(points, at);
      const own = group?.sections.find((s) => s.points === points);
      if (!group || group.stuck || !own) return;
      const { first, last } = own.section;
      const near = Math.floor(at);
      // The nearest two points always help, also when the rope is thin.
      const reach = Math.max(width, 1.2);
      const weightOf = (k: number) =>
        isFree(own, k) ? Math.max(0, 1 - ((k - at) / reach) * ((k - at) / reach)) : 0;
      // What the place itself moves by when each point moves by its weight.
      const effect = weightOf(near) * (near + 1 - at) + weightOf(near + 1) * (at - near);
      if (effect === 0) return;
      const size = amount / Math.max(effect, 0.25);
      for (let k = Math.max(first, near - 5); k <= Math.min(last, near + 6); k++) {
        const weight = weightOf(k) * size;
        points[k * 3] = (points[k * 3] as number) + by.x * weight;
        points[k * 3 + 1] = (points[k * 3 + 1] as number) + by.y * weight;
        points[k * 3 + 2] = (points[k * 3 + 2] as number) + by.z * weight;
      }
    },
    finish(pushHooks) {
      const moving = groups.filter((group) => !group.stuck);
      if (moving.length === 0) return;
      for (let n = 0; n < PUSHES; n++) {
        pushHooks();
        for (const { neighbours, sections } of moving) {
          for (const s of sections) if (s.pulled) roundBends(s, MAX_MOVE, n % 2 === 1);
          for (const pair of neighbours) keepSides(pair, part);
          for (const pair of neighbours) keepOrder(pair, part);
        }
      }
      for (const group of moving) {
        for (const section of group.sections) if (section.pulled) keepOutside(section, part);
        limit(group);
      }
    },
    undo(points, at) {
      const group = groupAt(points, at);
      if (!group || group.stuck) return;
      eachValue(group, (own, i, old) => {
        own[i] = old;
      });
      group.stuck = true;
    },
    canGive(places) {
      return places.some(({ points, at }) => {
        const group = groupAt(points, at);
        if (!group || group.stuck) return false;
        return group.stretches.every((s) => s.most - pathLength(s.points, s.first, s.last) > TAUT);
      });
    },
    moved() {
      let largest = 0;
      for (const group of groups) {
        eachValue(group, (points, i, old) => {
          largest = Math.max(largest, Math.abs((points[i] as number) - old));
        });
      }
      return largest;
    },
    openings(lastPlace) {
      return groups.flatMap(({ from, to, sections }) =>
        sections
          .filter((s) => s.pulled)
          .map(({ rope, points, section }) => ({
            rope,
            between: [from, to] as const,
            points: points.slice(section.first * 3, (section.last + 1) * 3),
            pull: network.pulls.find(
              (p) => p.rope === rope && p.between[0] === from && p.between[1] === to,
            ),
            until: lastPlace(from, to),
          })),
      );
    },
  };
}
