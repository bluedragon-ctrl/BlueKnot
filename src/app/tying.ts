import type { SurfacePosition } from '../model/geometry.ts';
import { buildNetwork, type Network } from '../model/network.ts';
import { createStartingTie } from '../model/startingTie.ts';
import type { Crossing, Pull, Step, Tie } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { updateCrossings } from '../solver/crossings.ts';
import { layRopes, type RopeLine } from '../solver/layRopes.ts';
import {
  type LooseCache,
  lengthOfPlaces,
  looseRope,
  rememberLooseRope,
  renumber,
  resolveLooseRopes,
  withLooseRope,
} from '../solver/looseRopes.ts';
import { dragEnd, type Route, routeLength, routeTurns } from '../solver/route.ts';
import { settle } from '../solver/settle.ts';
import { stackRopes } from '../solver/stackRopes.ts';
import { createTightener } from '../solver/tighten.ts';

/** What is on screen: the result of a tie's steps, possibly with an unfinished one. */
export interface Scene {
  readonly network: Network;
  readonly lines: readonly RopeLine[];
  /** The same ropes before those on top were raised over the others. */
  readonly flat: readonly RopeLine[];
}

/** Something the user can take hold of. */
export type Grip =
  | { readonly kind: 'section'; readonly rope: string; readonly between: readonly [string, string] }
  | { readonly kind: 'end'; readonly rope: string };

export interface DragState {
  readonly taut: boolean;
  /** False when the solver gave up before the ropes came to rest. */
  readonly settled: boolean;
  /** Only while wrapping. */
  readonly wrap?: {
    readonly turns: number;
    readonly left: number;
    readonly under: boolean;
    /** The rope should go under, but a knot is in the way. */
    readonly blocked: boolean;
  };
}

/** One drag, from taking the rope to letting go. */
export interface Drag {
  readonly grip: Grip;
  /** `under` passes a wrapped rope under what it reaches next. */
  moveTo(target: SurfacePosition, under?: boolean): DragState;
  /** Stores the drag as a step. */
  finish(): void;
  cancel(): void;
}

export interface TightenState {
  /** Rope taken out since the button was pressed, in centimetres. */
  readonly amount: number;
  readonly turns: number;
  readonly left: number;
  /** Nothing more can be taken out. */
  readonly tight: boolean;
}

/** Pulling slack out of a loose rope, from pressing the button to letting go. */
export interface Tightening {
  /** Takes out up to `amount` more, in centimetres, with a limited amount of work. */
  advance(amount: number): TightenState;
  /** Stores the result as a step. */
  finish(): void;
}

export interface Tying {
  readonly scene: Scene;
  setThickness(thickness: number): void;
  reset(): void;
  /** `at` is the place along the section, from 0 to 1. */
  startDrag(grip: Grip, at: number, mirror: boolean): Drag;
  startTightening(rope: string): Tightening;
}

/** Taking a section this close to where it is already held keeps that place. */
const SAME_PLACE = 0.15;
/** Rounds of tightening in one go, which keeps the picture moving on slow computers. */
const TIGHTEN_ROUNDS = 12;

/** Holds the tie being made, and turns drags into steps. */
export function createTying(
  part: ShapePart,
  startThickness: number,
  onChange: (scene: Scene) => void,
): Tying {
  let thickness = startThickness;
  let steps: readonly Step[] = [];
  let nextId = 1;
  const cache: LooseCache = new Map();

  const tieWith = (extra: readonly Step[]): Tie => {
    const tie = createStartingTie(thickness);
    return { ...tie, steps: [...tie.steps, ...steps, ...extra] };
  };
  /** `from` only makes settling faster. Finished steps always start from the laid ropes. */
  const solve = (extra: readonly Step[], from?: readonly RopeLine[]) => {
    const built = buildNetwork(tieWith(extra));
    const settled = (pulls: readonly Pull[]) =>
      settle(built, part, layRopes(built, part), pulls).lines;
    const network = resolveLooseRopes(built, part, settled, cache);
    const laid = layRopes(network, part);
    const start = from
      ? laid.map((line) => (isLoose(network, line.rope) ? line : find(from, line.rope)))
      : laid;
    const result = settle(network, part, start, network.pulls);
    const flat = result.lines;
    return { ...result, network, flat, lines: stackRopes(network, part, flat) };
  };

  let scene: Scene = solve([]);
  const show = (next: Scene) => {
    scene = next;
    onChange(scene);
  };
  const rebuild = () => show(solve([]));
  const commit = (step: Step | undefined) => {
    if (step) {
      steps = [...steps, step];
      nextId++;
    }
    rebuild();
  };

  const startPull = (grip: Grip & { kind: 'section' }, at: number, mirror: boolean): Drag => {
    const { rope, between } = grip;
    const isSame = (pull: Pull) =>
      pull.rope === rope && pull.between[0] === between[0] && pull.between[1] === between[1];
    const held = scene.network.pulls.find(isSame);
    const place = held && Math.abs(held.at - at) < SAME_PLACE ? held.at : at;
    let step: Step | undefined;
    return {
      grip,
      moveTo(to) {
        step = { id: `u${nextId}`, do: 'pull', rope, between, at: place, to, mirror };
        const next = solve([step], scene.flat);
        show(next);
        const own = next.network.pulls.findIndex(isSame);
        return { taut: next.taut.includes(own), settled: next.settled };
      },
      finish: () => commit(step),
      cancel: rebuild,
    };
  };

  const startWrap = (grip: Grip & { kind: 'end' }): Drag => {
    const { rope } = grip;
    const total = scene.network.ropes.get(rope)?.length ?? 0;
    // Only this rope moves, so the others can stay as they are.
    const others = scene.flat;
    const { network: base } = scene;
    const old = looseRope(base, rope);
    let { route, crossings }: { route: Route; crossings: readonly Crossing[] } = old;
    // Tightened places are not stored, so the new path only says what comes after them.
    const isTightened = steps.some((s) => s.do === 'tighten' && s.rope === rope);
    let wasUnder: boolean | undefined;
    let step: Step | undefined;
    return {
      grip,
      moveTo(target, under = false) {
        const before = route.path;
        // Up to its last crossing, a tightened rope may be tied to something.
        const firm = isTightened ? Math.ceil(Math.max(0, ...crossings.map((c) => c.at))) : 0;
        const dragged = dragEnd(part, route, target, total, firm);
        route = dragged.route;
        const { path } = route;
        let unchanged = 0;
        while (unchanged < path.length - 1 && path[unchanged] === before[unchanged]) unchanged++;

        const uncrossed = withLooseRope(base, rope, { route, crossings: [] });
        const flat = layRopes(uncrossed, part).map((line) =>
          isLoose(uncrossed, line.rope) ? line : find(others, line.rope),
        );
        const met = updateCrossings({
          lines: flat,
          network: uncrossed,
          part,
          rope,
          previous: crossings,
          unchanged,
          under,
          changed: wasUnder !== undefined && wasUnder !== under,
        });
        crossings = met.crossings;
        wasUnder = under;
        step = isTightened
          ? continued(part, `u${nextId}`, rope, old.route, { path, crossings })
          : { id: `u${nextId}`, do: 'wrap', rope, path, crossings };
        const network = withLooseRope(base, rope, { route, crossings });
        show({ network, flat, lines: stackRopes(network, part, flat) });
        const left = Math.max(0, total - routeLength(part, route));
        const wrap = { turns: routeTurns(route), left, under, blocked: met.blocked };
        return { taut: dragged.taut, settled: true, wrap };
      },
      finish: () => commit(step),
      cancel: rebuild,
    };
  };

  const startTightening = (rope: string): Tightening => {
    const { network: base, flat: others } = scene;
    const total = base.ropes.get(rope)?.length ?? 0;
    const fixed = others.filter((line) => !line.along);
    const loose = looseRope(base, rope);
    const tightener = createTightener({ network: base, part, rope, ...loose, others: fixed });
    let amount = 0;
    return {
      advance(more) {
        const next = tightener.tightenTo(amount + more, TIGHTEN_ROUNDS);
        if (next.amount > amount) {
          amount = next.amount;
          const network = withLooseRope(base, rope, next);
          const flat = layRopes(network, part).map((line) =>
            isLoose(network, line.rope) ? line : find(others, line.rope),
          );
          show({ network, flat, lines: stackRopes(network, part, flat) });
        }
        const { route, tight } = next;
        const left = Math.max(0, total - routeLength(part, route));
        return { amount, turns: routeTurns(route), left, tight };
      },
      finish() {
        if (amount === 0) return;
        const step: Step = { id: `u${nextId}`, do: 'tighten', rope, amount };
        // Working it out from the step gives the same result, which the tests check.
        rememberLooseRope(
          buildNetwork(tieWith([step])),
          rope,
          looseRope(scene.network, rope),
          cache,
        );
        commit(step);
      },
    };
  };

  return {
    get scene() {
      return scene;
    },
    setThickness(value) {
      thickness = value;
      cache.clear();
      rebuild();
    },
    reset() {
      steps = [];
      cache.clear();
      rebuild();
    },
    startDrag: (grip, at, mirror) =>
      grip.kind === 'end' ? startWrap(grip) : startPull(grip, at, mirror),
    startTightening,
  };
}

/** A path that continues from a rope as it lies now, storing only what is new. */
function continued(
  part: ShapePart,
  id: string,
  rope: string,
  old: Route,
  { path, crossings }: { path: Route['path']; crossings: readonly Crossing[] },
): Step {
  let kept = 0;
  while (kept < path.length - 1 && path[kept] === old.path[kept]) kept++;
  return {
    id,
    do: 'wrap',
    rope,
    path: path.slice(kept),
    crossings: renumber(
      crossings.filter((c) => c.at >= kept),
      -kept,
    ),
    after: lengthOfPlaces(part, old, kept),
  };
}

function isLoose(network: Network, rope: string): boolean {
  return network.sections.some((section) => section.rope === rope && section.route);
}

function find(lines: readonly RopeLine[], rope: string): RopeLine {
  const line = lines.find((l) => l.rope === rope);
  if (!line) throw new Error(`Unknown rope "${rope}"`);
  return line;
}
