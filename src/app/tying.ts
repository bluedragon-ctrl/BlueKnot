import type { SurfacePosition } from '../model/geometry.ts';
import { buildNetwork, type Network } from '../model/network.ts';
import { createStartingTie, DOUBLED, type StrandChoice } from '../model/startingTie.ts';
import {
  type Crossing,
  type Passing,
  type Pull,
  type RopeSpec,
  ropeWidth,
  type Step,
  type Tie,
  type WrapStep,
} from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { updateCrossings } from '../solver/crossings.ts';
import { layRopes, pathLength, type RopeLine } from '../solver/layRopes.ts';
import { liftRopes, lowerRopes, stillInSpace } from '../solver/lift3d.ts';
import {
  crossingsAfter,
  type LooseCache,
  type LooseRope,
  lengthOfPlaces,
  looseRope,
  nearestPin,
  needsPulling,
  rememberLooseRope,
  resolveLooseRopes,
  stillHeld,
  stillPinned,
  withLooseRope,
} from '../solver/looseRopes.ts';
import { lengthBefore, movePart } from '../solver/movePart.ts';
import { currentOpenings, settleNetwork, withOpenings } from '../solver/openings.ts';
import type { Meeting } from '../solver/passing.ts';
import { dragEnd, type Route, routeLength, routeTurns } from '../solver/route.ts';
import { stackRopes } from '../solver/stackRopes.ts';
import { canPull, createTightener, pullEnd } from '../solver/tighten.ts';
import { type Calculator, calculateHere, type Pulled } from './calculator.ts';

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
  | { readonly kind: 'part'; readonly rope: string; readonly place: number }
  /** The same place, for pinning the rope from there to where the mouse goes. */
  | { readonly kind: 'pin'; readonly rope: string; readonly place: number };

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
  /** Only while pinning: the stretch, counted along the path. */
  readonly pin?: {
    /** Where the mouse is now. */
    readonly place: number;
    readonly from: number;
    readonly to: number;
    /** In centimetres. */
    readonly length: number;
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
  /** Only in 3D: false while rope still makes room for its thickness. It is not a result yet. */
  readonly ready: boolean;
}

/** Pulling slack out of a loose rope, from pressing the button to letting go. */
export interface Tightening {
  /**
   * Takes out up to `amount` more, in centimetres, with a limited amount of work. In 3D, where the
   * work runs ahead of what is shown, no more than `most` is taken out in all.
   */
  advance(amount: number, most?: number): TightenState;
  /** Stores the result as a step. */
  finish(): void;
}

export interface Tying {
  readonly scene: Scene;
  /** All steps so far, without an unfinished one. */
  readonly tie: Tie;
  /** The last finished or cancelled drag since the last reset. */
  readonly lastDrag: DragRecord | undefined;
  /** A rope is being dragged or tightened, or the ropes are still being worked out. */
  readonly busy: boolean;
  /** Tightens ropes as strands in space, and works everything out again from the steps. */
  setIn3D(in3D: boolean): void;
  setThickness(thickness: number): void;
  /** Makes ropes single or doubled, and works everything out again from the steps. */
  setStrands(choice: Partial<StrandChoice>): void;
  reset(): void;
  /** `at` is the place along the section, from 0 to 1. */
  startDrag(grip: Grip, at: number, mirror: boolean): Drag;
  startTightening(rope: string): Tightening;
  /**
   * Pins a place of a loose rope, or removes the pin there. With `onlyRemove`, no pin is added.
   */
  togglePin(rope: string, place: number, onlyRemove?: boolean): void;
}

/** Taking a section this close to where it is already held keeps that place. */
const SAME_PLACE = 0.15;
/** Furthest a part of a rope is moved around the object in one drag, in turns. */
const FURTHEST = 0.45;
/** Rope this close to the mouse is looked at while pinning, in centimetres along it. */
const PIN_STEP = 2;
/** A pin can be removed by clicking this close to it, in centimetres along the rope. */
const PIN_REACH = 1;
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

export interface TyingOptions {
  /** Tightens ropes as strands in space. */
  readonly in3D?: boolean;
  /** Does the slow work. It is done here if missing. */
  readonly calculator?: Calculator;
  /** Told when ropes start to be worked out beside the drawing, and when that is done. */
  readonly onWork?: (isWorking: boolean) => void;
}

/** Holds the tie being made, and turns drags into steps. `startSteps` continues an earlier tie. */
export function createTying(
  part: ShapePart,
  startThickness: number,
  onChange: (scene: Scene) => void,
  startSteps: readonly Step[] = [],
  startStrands = DOUBLED,
  { in3D: startIn3D = false, calculator = calculateHere(part), onWork }: TyingOptions = {},
): Tying {
  let in3D = startIn3D;
  let thickness = startThickness;
  let strands = startStrands;
  let steps = startSteps;
  let nextId = steps.length + 1;
  let busy = false;
  let lastDrag: DragRecord | undefined;
  const cache: LooseCache = new Map();
  /**
   * Where ropes are worked out beside the drawing, that takes long enough to keep the results of
   * every thickness and number of strands. Each is stored by all it depends on.
   */
  const forgetOthers = () => {
    if (!calculator.solve) cache.clear();
  };

  const tieWith = (extra: readonly Step[]): Tie => {
    const tie = createStartingTie(thickness, strands);
    return { ...tie, in3D, steps: [...tie.steps, ...steps, ...extra] };
  };
  const solve = (extra: readonly Step[]) => solveTie(tieWith(extra), part, cache);

  let scene: Scene = solve([]);
  const show = (next: Scene) => {
    scene = next;
    onChange(scene);
  };
  /** Stops working out the ropes, when they changed again meanwhile. */
  let stopWaiting: (() => void) | undefined;
  const rebuild = () => {
    stopWaiting?.();
    stopWaiting = undefined;
    const tie = tieWith([]);
    if (!calculator.solve || !needsPulling(buildNetwork(tie), cache)) {
      busy = false;
      show(solveTie(tie, part, cache));
      return;
    }
    // Until they are ready, the old ropes show the new thickness.
    busy = true;
    stopWaiting = calculator.solve(tie, (results) => {
      stopWaiting = undefined;
      for (const [key, loose] of results) cache.set(key, loose);
      rebuild();
      onWork?.(false);
    });
    show(inOtherSize(scene, tie));
    onWork?.(true);
  };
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
    const isChanged = steps.some((s) => s.do !== 'wrap' && 'rope' in s && s.rope === rope);
    // In 3D, only the button pulls. Dragging the end lays more rope.
    const pulls =
      !in3D &&
      isTightened &&
      canPull({ network: base, part, rope, ...old, others: others.filter((l) => !l.along) });
    const oldLength = routeLength(part, old.route);
    let pins = old.pins ?? [];
    let wasUnder: boolean | undefined;
    let step: WrapStep | undefined;
    let shownRope: LooseRope = old;
    return {
      grip,
      moveTo(target, under = false) {
        const before = route.path;
        // Up to its last crossing, a tightened rope may be tied to something.
        const tied = isTightened ? Math.ceil(Math.max(0, ...crossings.map((c) => c.at))) : 0;
        const firm = Math.max(tied, pins.at(-1)?.to ?? 0);
        const dragged = dragEnd(part, route, target, total, firm);
        route = dragged.route;
        const { path } = route;
        const unchanged = samePlaces(path, before);

        pins = stillPinned(old.pins ?? [], samePlaces(path, old.route.path));

        // Picking up a hook lets go of the ropes it held open.
        const held = stillHeld(base.openings ?? [], unchanged);
        if (held.length < (base.openings ?? []).length) {
          base = { ...base, openings: held };
          others = settleNetwork(base, part).lines;
        }
        const { openings = [] } = base;

        const space = stillInSpace(old, route);
        const uncrossed = withLooseRope(base, rope, { route, crossings: [], openings, space });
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
        let shown: LooseRope = { route, crossings, openings, pins, space };
        const added = routeLength(part, route) - oldLength;
        let pulling = false;
        if (pulls && openings.length > 0 && added > 0) {
          const fixed = others.filter((line) => !line.along);
          const pulled = pullEnd(
            { network: base, part, rope, route, crossings, pins, others: fixed },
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
        shown = { ...moved, space: stillInSpace(old, moved.route) };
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

  /** Pins the rope from where it was taken to where the mouse goes along it. */
  const startPin = (grip: Grip & { kind: 'pin' }): Drag => {
    const { rope, place: start } = grip;
    const { route } = looseRope(scene.network, rope);
    const { points, along } = find(scene.flat, rope);
    if (!along) throw new Error(`Rope "${rope}" has no loose end`);
    const count = along.length;
    let index = Math.max(
      0,
      along.findIndex((place) => place >= start),
    );
    let step: Step | undefined;
    return {
      grip,
      moveTo(to) {
        const target = part.toPoint(to);
        const away = (i: number) =>
          Math.hypot(
            (points[i * 3] as number) - target.x,
            (points[i * 3 + 1] as number) - target.y,
            (points[i * 3 + 2] as number) - target.z,
          );
        // Follows the rope step by step, so it does not jump to another part that passes close by.
        for (let from = -1; from !== index; ) {
          from = index;
          for (const way of [-1, 1]) {
            let passed = 0;
            for (let i = from + way; i >= 0 && i < count && passed < PIN_STEP; i += way) {
              passed += pathLength(points, Math.min(i, i - way), Math.max(i, i - way));
              if (away(i) < away(index)) index = i;
            }
          }
        }
        const place = along[index] as number;
        const [from, end] = [Math.min(start, place), Math.max(start, place)];
        const [before, after] = [lengthBefore(part, route, from), lengthBefore(part, route, end)];
        step = { id: `u${nextId}`, do: 'pin', rope, from: before, to: after };
        const pin = { place, from, to: end, length: after - before };
        return { taut: false, settled: true, pin };
      },
      finish: () => commit(step),
      cancel: rebuild,
    };
  };

  const togglePin = (rope: string, place: number, onlyRemove = false) => {
    const { route, pins = [] } = looseRope(scene.network, rope);
    const at = lengthBefore(part, route, place);
    const width = ropeWidth(scene.network.ropes.get(rope) as RopeSpec);
    const reach = Math.max(PIN_REACH, width);
    const pin = nearestPin(pins, place);
    if (pin) {
      const from = lengthBefore(part, route, pin.from);
      const to = lengthBefore(part, route, pin.to);
      if (at > from - reach && at < to + reach) {
        commit({ id: `u${nextId}`, do: 'unpin', rope, at: (from + to) / 2 });
        return;
      }
    }
    if (!onlyRemove) commit({ id: `u${nextId}`, do: 'pin', rope, from: at, to: at });
  };

  const startTightening3D = (rope: string): Tightening => {
    const { network: base, flat } = scene;
    const total = base.ropes.get(rope)?.length ?? 0;
    const others = flat.filter((line) => !line.along);
    const input = { network: base, part, rope, others };
    const lifted = liftRopes(input);
    const pulling = calculator.startPull(lifted.strands);
    let last: Pulled | undefined;
    let turns = routeTurns(looseRope(base, rope).route);
    let left = total - routeLength(part, looseRope(base, rope).route);
    busy = true;
    const showRope = (loose: LooseRope) => {
      const network = withLooseRope(base, rope, loose);
      const lying = flatRopes(network, part, others);
      show({ network, flat: lying, lines: stackRopes(network, part, lying) });
    };
    return {
      advance(more, most) {
        const next = pulling.advance(more, most);
        if (next && next !== last) {
          last = next;
          const loose = lowerRopes(input, lifted, next.strands, false);
          showRope(loose);
          turns = routeTurns(loose.route);
          left = Math.max(0, total - routeLength(part, loose.route));
        }
        const { amount = 0, tight = false, ready = false } = last?.state ?? {};
        return { amount, turns, left, tight, ready };
      },
      finish() {
        pulling.stop();
        busy = false;
        if (!last?.state.ready) {
          rebuild();
          return;
        }
        const { amount, rounds, tight } = last.state;
        const step: Step = { id: `u${nextId}`, do: 'tighten', rope, amount, rounds, tight };
        // Repeating as many rounds gives the same result, which the tests check.
        const loose = lowerRopes(input, lifted, last.strands, true);
        rememberLooseRope(buildNetwork(tieWith([step])), rope, loose, cache);
        commit(step);
      },
    };
  };

  const startTightening = (rope: string): Tightening => {
    if (in3D) return startTightening3D(rope);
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
        return { amount, turns: routeTurns(route), left, tight, ready: true };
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
      // A click moves nothing, and would only hide the drag before it.
      if (moves.length > 0) lastDrag = { tie, grip, at, mirror, moves, kept };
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
      forgetOthers();
      rebuild();
    },
    setIn3D(value) {
      in3D = value;
      // Both results are kept, so that switching to and fro is quick.
      rebuild();
    },
    setStrands(choice) {
      strands = { ...strands, ...choice };
      forgetOthers();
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
        if (grip.kind === 'pin') return startPin(grip);
        return grip.kind === 'end' ? startWrap(grip) : startPull(grip, at, mirror);
      };
      return recorded(start(), grip, at, mirror);
    },
    startTightening,
    togglePin,
  };
}

/** The same ropes in another thickness, or single instead of doubled, until they are worked out. */
function inOtherSize({ network, lines, flat }: Scene, tie: Tie): Scene {
  const ropes = new Map(tie.ropes.map((rope) => [rope.id, rope]));
  const isSame = ({ rope }: RopeLine) =>
    ropes.get(rope)?.strands === network.ropes.get(rope)?.strands;
  const changed = (line: RopeLine): RopeLine => {
    const { space, ...rest } = line;
    // A new object, as lines that stay the same are not drawn again.
    return space && isSame(line) ? { ...rest, space } : rest;
  };
  return { network: { ...network, ropes }, flat, lines: lines.map(changed) };
}

/** How many places at the start of a path are the same as before. Its end never counts. */
function samePlaces(path: Route['path'], before: Route['path']): number {
  let same = 0;
  while (same < path.length - 1 && path[same] === before[same]) same++;
  return same;
}

/** A path that continues from a rope as it lies now, storing only what is new. */
function continued(
  part: ShapePart,
  id: string,
  rope: string,
  old: Route,
  { path, crossings }: { path: Route['path']; crossings: readonly Crossing[] },
): WrapStep {
  const kept = samePlaces(path, old.path);
  return {
    id,
    do: 'wrap',
    rope,
    path: path.slice(kept),
    crossings: crossingsAfter(part, old, kept, crossings),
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
