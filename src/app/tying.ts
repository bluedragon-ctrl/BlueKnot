import type { SurfacePosition } from '../model/geometry.ts';
import { buildNetwork, type Network } from '../model/network.ts';
import { createStartingTie, DOUBLED, type StrandChoice } from '../model/startingTie.ts';
import type { Crossing, Passing, Pull, Step, Tie, WrapStep } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { updateCrossings } from '../solver/crossings.ts';
import { layRopes, type RopeLine } from '../solver/layRopes.ts';
import {
  type LooseCache,
  type LooseRope,
  lengthOfPlaces,
  looseRope,
  rememberLooseRope,
  renumber,
  resolveLooseRopes,
  stillHeld,
  withLooseRope,
} from '../solver/looseRopes.ts';
import { lengthBefore, movePart } from '../solver/movePart.ts';
import { currentOpenings, settleNetwork, withOpenings } from '../solver/openings.ts';
import type { Meeting } from '../solver/passing.ts';
import { dragEnd, type Route, routeLength, routeTurns } from '../solver/route.ts';
import { stackRopes } from '../solver/stackRopes.ts';
import { canPull, createTightener, pullEnd } from '../solver/tighten.ts';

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
  | { readonly kind: 'end'; readonly rope: string }
  /** Any other place of a loose rope, counted along its path as in `Crossing`. */
  | { readonly kind: 'part'; readonly rope: string; readonly place: number };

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
    /** The rope is tight and pulls a section it is hooked on. */
    readonly pulling: boolean;
  };
  /** Only while moving a part of a loose rope. */
  readonly part?: {
    /** Where the held place is now, counted along the path. */
    readonly place: number;
    readonly left: number;
    /** Another rope, a knot or a hook is in the way. */
    readonly stopped: boolean;
    /** What it does at the next rope. */
    readonly meeting: Meeting;
    /** The rope should go under, but a knot is in the way. */
    readonly blocked: boolean;
  };
}

/** One drag, from taking the rope to letting go. */
export interface Drag {
  readonly grip: Grip;
  /**
   * `under` passes the loose rope under what it reaches next. With `stop`, a held part of it
   * stops there instead.
   */
  moveTo(target: SurfacePosition, under?: boolean, stop?: boolean): DragState;
  /** Stores the drag as a step. */
  finish(): void;
  cancel(): void;
}

/** Everything that went into one drag, so that it can be repeated exactly. */
export interface DragRecord {
  /** The tie before the drag, as it was then. */
  readonly tie: Tie;
  readonly grip: Grip;
  readonly at: number;
  readonly mirror: boolean;
  readonly moves: readonly {
    readonly to: SurfacePosition;
    readonly under: boolean;
    readonly stop: boolean;
  }[];
  /** False when the drag was cancelled. */
  readonly kept: boolean;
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
  /** All steps so far, without an unfinished one. */
  readonly tie: Tie;
  /** The last finished or cancelled drag since the last reset. */
  readonly lastDrag: DragRecord | undefined;
  /** A rope is being dragged or tightened. */
  readonly busy: boolean;
  setThickness(thickness: number): void;
  /** Makes ropes single or doubled, and works everything out again from the steps. */
  setStrands(choice: Partial<StrandChoice>): void;
  reset(): void;
  /** `at` is the place along the section, from 0 to 1. */
  startDrag(grip: Grip, at: number, mirror: boolean): Drag;
  startTightening(rope: string): Tightening;
}

/** Taking a section this close to where it is already held keeps that place. */
const SAME_PLACE = 0.15;
/** Furthest a part of a rope is moved around the object in one drag, in turns. */
const FURTHEST = 0.45;
/** Rounds of tightening in one go, which keeps the picture moving on slow computers. */
const TIGHTEN_ROUNDS = 12;

/**
 * Works out how the ropes of a tie lie. Always starts from the laid ropes, also during a drag.
 * Starting from the last picture would be faster, but ropes pushing each other could then rest
 * elsewhere and jump on release.
 */
export function solveTie(tie: Tie, part: ShapePart, cache: LooseCache) {
  const built = buildNetwork(tie);
  const settled = (network: Network) => settleNetwork(network, part).lines;
  const network = resolveLooseRopes(built, part, settled, cache);
  const result = settleNetwork(network, part);
  const flat = result.lines;
  return { ...result, network, flat, lines: stackRopes(network, part, flat) };
}

/** Holds the tie being made, and turns drags into steps. `startSteps` continues an earlier tie. */
export function createTying(
  part: ShapePart,
  startThickness: number,
  onChange: (scene: Scene) => void,
  startSteps: readonly Step[] = [],
  startStrands = DOUBLED,
): Tying {
  let thickness = startThickness;
  let strands = startStrands;
  let steps = startSteps;
  let nextId = steps.length + 1;
  let busy = false;
  let lastDrag: DragRecord | undefined;
  const cache: LooseCache = new Map();

  const tieWith = (extra: readonly Step[]): Tie => {
    const tie = createStartingTie(thickness, strands);
    return { ...tie, steps: [...tie.steps, ...steps, ...extra] };
  };
  const solve = (extra: readonly Step[]) => solveTie(tieWith(extra), part, cache);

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
        const next = solve([step]);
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
    // The others stay as they are, unless this one holds them open.
    let others = scene.flat;
    let { network: base } = scene;
    const old = looseRope(base, rope);
    let { route, crossings }: { route: Route; crossings: readonly Crossing[] } = old;
    const isTightened = steps.some((s) => s.do === 'tighten' && s.rope === rope);
    // Such places are not stored, so the new path only says what comes after them.
    const isChanged = isTightened || steps.some((s) => s.do === 'move' && s.rope === rope);
    const pulls =
      isTightened &&
      canPull({ network: base, part, rope, ...old, others: others.filter((l) => !l.along) });
    const oldLength = routeLength(part, old.route);
    let wasUnder: boolean | undefined;
    let step: WrapStep | undefined;
    let shownRope: LooseRope = old;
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

        // Picking up a hook lets go of the ropes it held open.
        const held = stillHeld(base.openings ?? [], unchanged);
        if (held.length < (base.openings ?? []).length) {
          base = { ...base, openings: held };
          others = settleNetwork(base, part).lines;
        }
        const { openings = [] } = base;

        const uncrossed = withLooseRope(base, rope, { route, crossings: [], openings });
        const flat = flatRopes(uncrossed, part, others);
        const met = updateCrossings({
          lines: flat,
          network: uncrossed,
          part,
          rope,
          previous: crossings,
          previousCount: before.length,
          unchanged,
          under,
          changed: wasUnder !== undefined && wasUnder !== under,
        });
        crossings = met.crossings;
        wasUnder = under;
        step = isChanged
          ? continued(part, `u${nextId}`, rope, old.route, { path, crossings })
          : { id: `u${nextId}`, do: 'wrap', rope, path, crossings };
        let shown: LooseRope = { route, crossings, openings };
        const added = routeLength(part, route) - oldLength;
        let pulling = false;
        if (pulls && openings.length > 0 && added > 0) {
          const fixed = others.filter((line) => !line.along);
          const pulled = pullEnd(
            { network: base, part, rope, route, crossings, others: fixed },
            added,
          );
          if (pulled.amount > 0) {
            shown = pulled;
            step = { ...step, tighten: pulled.amount };
            pulling = pulled.canGive;
          }
        }
        shownRope = shown;
        const network = withLooseRope(base, rope, shown);
        const lying = shown.route === route ? flat : flatRopes(network, part, others);
        show({ network, flat: lying, lines: stackRopes(network, part, lying) });
        const left = Math.max(0, total - routeLength(part, shown.route));
        const turns = routeTurns(shown.route);
        const wrap = { turns, left, under, blocked: met.blocked, pulling };
        return { taut: dragged.taut, settled: true, wrap };
      },
      finish() {
        if (step?.tighten !== undefined) {
          rememberLooseRope(buildNetwork(tieWith([step])), rope, shownRope, cache);
        }
        commit(step);
      },
      cancel: rebuild,
    };
  };

  const startMove = ({ rope, place: from }: Grip & { kind: 'part' }): Drag => {
    const { network: base, flat: others } = scene;
    const total = base.ropes.get(rope)?.length ?? 0;
    const old = looseRope(base, rope);
    const at = lengthBefore(part, old.route, from);
    const input = {
      network: base,
      part,
      rope,
      ...old,
      others: others.filter((line) => !line.along),
    };
    const nearest = old.route.path[Math.round(from) - 1] ?? old.route.start;
    let around = 0;
    let previous = nearest.u;
    let step: Step | undefined;
    let shown: LooseRope = old;
    /** What it met in the last picture, and which of these ropes it crossed. */
    let met: { passing: readonly Passing[]; crossed: readonly Passing[] } | undefined;
    let state: DragState = {
      taut: false,
      settled: true,
      part: {
        place: from,
        left: total - routeLength(part, old.route),
        stopped: false,
        meeting: 'over',
        blocked: false,
      },
    };
    return {
      grip: { kind: 'part', rope, place: from },
      moveTo(to, under = false, stop = false) {
        const meeting = stop ? 'stop' : under ? 'under' : 'over';
        // Halfway around the object, the shorter way there would suddenly be the other one.
        around += to.u - previous - Math.round(to.u - previous);
        previous = to.u;
        if (Math.abs(around) > FURTHEST) return state;
        // Always from where the rope was taken, so moving back undoes everything.
        // Crossed ropes keep their choice until the rope is moved back. Others get the current one.
        const known = (met?.passing ?? []).flatMap((p) => {
          if (met?.crossed.includes(p)) return [p];
          return stop ? [] : [{ ...p, under }];
        });
        const moved = movePart(input, at, to, known, meeting);
        shown = moved;
        met = moved;
        const { passing } = moved;
        step = { id: `u${nextId}`, do: 'move', rope, at, to, passing };
        const network = withLooseRope(base, rope, shown);
        const flat = flatRopes(network, part, others);
        show({ network, flat, lines: stackRopes(network, part, flat) });
        const { place, taut, stopped, blocked } = moved;
        const left = Math.max(0, total - routeLength(part, moved.route));
        state = { taut, settled: true, part: { place, left, stopped, meeting, blocked } };
        return state;
      },
      finish() {
        if (step) rememberLooseRope(buildNetwork(tieWith([step])), rope, shown, cache);
        commit(step);
      },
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
    busy = true;
    return {
      advance(more) {
        const next = tightener.tightenTo(amount + more, TIGHTEN_ROUNDS);
        if (next.amount > amount) {
          amount = next.amount;
          const network = withLooseRope(base, rope, next);
          const flat = flatRopes(network, part, others);
          show({ network, flat, lines: stackRopes(network, part, flat) });
        }
        const { route, tight } = next;
        const left = Math.max(0, total - routeLength(part, route));
        return { amount, turns: routeTurns(route), left, tight };
      },
      finish() {
        busy = false;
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

  /** Notes what happens in a drag, for a problem report. */
  const recorded = (drag: Drag, grip: Grip, at: number, mirror: boolean): Drag => {
    const tie = tieWith([]);
    const moves: { to: SurfacePosition; under: boolean; stop: boolean }[] = [];
    busy = true;
    const end = (kept: boolean) => {
      busy = false;
      lastDrag = { tie, grip, at, mirror, moves, kept };
    };
    return {
      grip: drag.grip,
      moveTo(to, under = false, stop = false) {
        moves.push({ to, under, stop });
        return drag.moveTo(to, under, stop);
      },
      finish() {
        end(true);
        drag.finish();
      },
      cancel() {
        end(false);
        drag.cancel();
      },
    };
  };

  return {
    get scene() {
      return scene;
    },
    get tie() {
      return tieWith([]);
    },
    get lastDrag() {
      return lastDrag;
    },
    get busy() {
      return busy;
    },
    setThickness(value) {
      thickness = value;
      cache.clear();
      rebuild();
    },
    setStrands(choice) {
      strands = { ...strands, ...choice };
      cache.clear();
      rebuild();
    },
    reset() {
      steps = [];
      strands = startStrands;
      lastDrag = undefined;
      cache.clear();
      rebuild();
    },
    startDrag(grip, at, mirror) {
      const start = () => {
        if (grip.kind === 'part') return startMove(grip);
        return grip.kind === 'end' ? startWrap(grip) : startPull(grip, at, mirror);
      };
      return recorded(start(), grip, at, mirror);
    },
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
): WrapStep {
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

/** The loose ropes as laid, and the others as they were, except where they are held open. */
function flatRopes(network: Network, part: ShapePart, others: readonly RopeLine[]) {
  const lines = layRopes(network, part).map((line) =>
    isLoose(network, line.rope) ? line : find(others, line.rope),
  );
  return withOpenings(lines, currentOpenings(network));
}

function isLoose(network: Network, rope: string): boolean {
  return network.sections.some((section) => section.rope === rope && section.route);
}

function find(lines: readonly RopeLine[], rope: string): RopeLine {
  const line = lines.find((l) => l.rope === rope);
  if (!line) throw new Error(`Unknown rope "${rope}"`);
  return line;
}
