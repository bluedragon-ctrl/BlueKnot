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
import { type KnotMark, knotMarks } from '../solver/findKnots.ts';
import { layRopes, pathLength, type RopeLine } from '../solver/layRopes.ts';
import { liftRopes, lowerRopes, stillInSpace } from '../solver/lift3d.ts';
import {
  crossingsAfter,
  knownResults,
  type LooseCache,
  type LooseRope,
  lastPinned,
  lengthOfPlaces,
  lockAt,
  looseRope,
  nearestPin,
  needsPulling,
  rememberLooseRope,
  resolveLooseRopes,
  stillHeld,
  stillPinned,
  withLooseRope,
} from '../solver/looseRopes.ts';
import { takePart } from '../solver/move3d.ts';
import { currentOpenings, settleNetwork, withOpenings } from '../solver/openings.ts';
import type { Meeting } from '../solver/passing.ts';
import { lengthBefore } from '../solver/places.ts';
import { createEndPull, type HandPlace } from '../solver/pullEnd.ts';
import { dragEnd, type Route, routeLength, routeTurns } from '../solver/route.ts';
import { stackRopes } from '../solver/stackRopes.ts';
import { type Calculator, calculateHere, type Pulled } from './calculator.ts';
import {
  type CleaningResult,
  isBetter,
  isSameKnot,
  isTidy,
  type Looks,
  looksOf,
} from './cleaning.ts';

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
    /** The rope pulls the ropes it is hooked on, instead of getting longer. */
    readonly pulling: boolean;
    /** The ropes have not caught up with the hand yet, so the drag goes on while it rests. */
    readonly following: boolean;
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
  /** The held rope belongs to a locked knot, so it stays. */
  readonly locked?: boolean;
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
  /** False while rope still makes room for its thickness. It is not a result yet. */
  readonly ready: boolean;
}

/** Pulling slack out of a loose rope, from pressing the button to letting go. */
export interface Tightening {
  /**
   * Takes out up to `amount` more, in centimetres, with a limited amount of work. As the work runs
   * ahead of what is shown, no more than `most` is taken out in all.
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
  setThickness(thickness: number): void;
  /** Makes ropes single or doubled, and works everything out again from the steps. */
  setStrands(choice: Partial<StrandChoice>): void;
  reset(): void;
  /** `at` is the place along the section, from 0 to 1. */
  startDrag(grip: Grip, at: number, mirror: boolean): Drag;
  startTightening(rope: string): Tightening;
  /**
   * Rounds sharp bends of a loose rope, and moves strands out of each other. Says what came of it,
   * unless something else changes before that.
   */
  cleanUp(rope: string, onDone: (result: CleaningResult) => void): void;
  /**
   * Pins a place of a loose rope, or removes the pin there.
   */
  togglePin(rope: string, place: number): void;
  /** The knots of a loose rope, locked or not. */
  knots(rope: string): readonly KnotMark[];
  /** Locks a knot, or unlocks it. */
  toggleLock(rope: string, knot: KnotMark): void;
}

/** Taking a section this close to where it is already held keeps that place. */
const SAME_PLACE = 0.15;
/** Furthest a part of a rope is moved around the object in one drag, in turns. */
const FURTHEST = 0.45;
/** Rope this close to the mouse is looked at while pinning, in centimetres along it. */
const PIN_STEP = 2;
/** A pin can be removed by clicking this close to it, in centimetres along the rope. */
const PIN_REACH = 1;
/** Rounds of pulling with the end for each picture. */
const PULL_ROUNDS = 8;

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
  { calculator = calculateHere(part), onWork }: TyingOptions = {},
): Tying {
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
    return { ...tie, steps: [...tie.steps, ...steps, ...extra] };
  };
  const solve = (extra: readonly Step[]) => solveTie(tieWith(extra), part, cache);

  let scene: Scene = solve([]);
  const show = (next: Scene) => {
    scene = next;
    onChange(scene);
  };
  /** Stops working out the ropes, when they changed again meanwhile. */
  let stopWaiting: (() => void) | undefined;
  /** Called once, when all steps are worked out and shown. */
  let whenShown: (() => void) | undefined;
  const rebuild = () => {
    stopWaiting?.();
    stopWaiting = undefined;
    const tie = tieWith([]);
    const built = buildNetwork(tie);
    if (!calculator.solve || !needsPulling(built, cache)) {
      busy = false;
      show(solveTie(tie, part, cache));
      const then = whenShown;
      whenShown = undefined;
      then?.();
      return;
    }
    // Until they are ready, the old ropes show the new thickness.
    busy = true;
    stopWaiting = calculator.solve(tie, knownResults(built, cache), (results) => {
      stopWaiting = undefined;
      for (const [key, loose] of results) cache.set(key, loose);
      // Before the ropes are shown, as something may be said about them then.
      onWork?.(false);
      rebuild();
    });
    show(inOtherSize(scene, tie));
    onWork?.(true);
  };
  const commit = (...added: readonly (Step | undefined)[]) => {
    for (const step of added) {
      if (!step) continue;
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

  /** Dragging the end pulls what it is hooked on. When that is stretched, it lays more rope. */
  const startEnd = (grip: Grip & { kind: 'end' }): Drag => {
    const { rope } = grip;
    const { network: base, flat } = scene;
    const total = base.ropes.get(rope)?.length ?? 0;
    const others = flat.filter((line) => !line.along);
    const input = { network: base, part, rope, others };
    const pull = steps.some((s) => s.do === 'tighten' && s.rope === rope)
      ? createEndPull(input)
      : undefined;
    if (!pull) return startLaying(grip);
    const hand: HandPlace[] = [];
    let laying: Drag | undefined;
    let laid: Step | undefined;
    const pullStep = (): Step | undefined =>
      hand.length > 0 ? { id: `u${nextId}`, do: 'pullEnd', rope, hand } : undefined;
    let settled = others;
    let opened = base.openings ?? [];
    const showRope = (loose: LooseRope) => {
      const network = withLooseRope(base, rope, loose);
      const { openings = [] } = network;
      // A section that nothing holds any more goes back.
      if (openings.length !== opened.length) settled = settleNetwork(network, part).lines;
      opened = openings;
      const lying = flatRopes(network, part, settled);
      show({ network, flat: lying, lines: stackRopes(network, part, lying) });
    };
    /** Keeps the result, so that it is not worked out again. */
    const settlePull = () => {
      const step = pullStep();
      if (!step) return;
      const loose = pull.lower();
      rememberLooseRope(buildNetwork(tieWith([step])), rope, loose, cache);
      showRope(loose);
    };
    return {
      grip,
      moveTo(to, under = false, stop = false) {
        if (!laying && (pull.stretched || pull.isBlocked(to))) {
          settlePull();
          laying = startLaying(grip, hand.length > 0 ? 1 : 0, (step) => {
            laid = step;
          });
        }
        if (laying) return laying.moveTo(to, under, stop);
        const rounds = pull.follow(to, PULL_ROUNDS);
        const last = hand.at(-1);
        if (last && isSamePlace(last.to, to)) {
          hand[hand.length - 1] = { to: last.to, rounds: last.rounds + rounds };
        } else if (rounds > 0) hand.push({ to, rounds });
        const loose = pull.lower();
        showRope(loose);
        const wrap = {
          turns: routeTurns(loose.route),
          left: Math.max(0, total - routeLength(part, loose.route)),
          under,
          blocked: false,
          pulling: true,
          following: rounds === PULL_ROUNDS,
        };
        return { taut: false, settled: true, wrap };
      },
      finish() {
        if (!laying) settlePull();
        commit(pullStep(), laid);
      },
      cancel: rebuild,
    };
  };

  /**
   * Lays more rope, or picks it up. In a drag that did something else first, `stepsBefore` steps
   * come before this one, and `onStep` is told about it instead of storing it.
   */
  const startLaying = (
    grip: Grip & { kind: 'end' },
    stepsBefore = 0,
    onStep?: (step: Step) => void,
  ): Drag => {
    const id = `u${nextId + stepsBefore}`;
    const { rope } = grip;
    const total = scene.network.ropes.get(rope)?.length ?? 0;
    // The others stay as they are, unless this one holds them open.
    let others = scene.flat;
    let { network: base } = scene;
    const old = looseRope(base, rope);
    let { route, crossings }: { route: Route; crossings: readonly Crossing[] } = old;
    const isTightened = steps.some((s) => s.do === 'tighten' && s.rope === rope);
    // Such places are not stored, so the new path only says what comes after them.
    const isChanged =
      stepsBefore > 0 || steps.some((s) => s.do !== 'wrap' && 'rope' in s && s.rope === rope);
    let pins = old.pins ?? [];
    let wasUnder: boolean | undefined;
    let step: WrapStep | undefined;
    return {
      grip,
      moveTo(target, under = false) {
        const before = route.path;
        // Up to its last crossing, a tightened rope may be tied to something.
        const tied = isTightened ? Math.ceil(Math.max(0, ...crossings.map((c) => c.at))) : 0;
        const firm = Math.max(tied, lastPinned(pins));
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
          ? continued(part, id, rope, old.route, { path, crossings })
          : { id, do: 'wrap', rope, path, crossings };
        onStep?.(step);
        const network = withLooseRope(base, rope, { route, crossings, openings, pins, space });
        show({ network, flat, lines: stackRopes(network, part, flat) });
        const left = Math.max(0, total - routeLength(part, route));
        const wrap = {
          turns: routeTurns(route),
          left,
          under,
          blocked: met.blocked,
          pulling: false,
          following: false,
        };
        return { taut: dragged.taut, settled: true, wrap };
      },
      finish: () => commit(step),
      cancel: rebuild,
    };
  };

  const startMove = ({ rope, place: from }: Grip & { kind: 'part' }): Drag => {
    const { network: base, flat: others } = scene;
    const total = base.ropes.get(rope)?.length ?? 0;
    const old = looseRope(base, rope);
    if (lockAt(old.pins ?? [], from)) {
      const state = { taut: false, settled: true, locked: true };
      return {
        grip: { kind: 'part', rope, place: from },
        moveTo: () => state,
        finish: () => {},
        cancel: () => {},
      };
    }
    const at = lengthBefore(part, old.route, from);
    const move = takePart(
      { network: base, part, rope, others: others.filter((line) => !line.along) },
      at,
    );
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
        const moved = move(to, met?.crossed ?? [], meeting);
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

  const togglePin = (rope: string, place: number) => {
    const { route, pins = [] } = looseRope(scene.network, rope);
    // A locked knot stays anyway.
    if (lockAt(pins, place)) return;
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
    commit({ id: `u${nextId}`, do: 'pin', rope, from: at, to: at });
  };

  const toggleLock = (rope: string, { lock, stretches }: KnotMark) => {
    const id = `u${nextId}`;
    if (lock) commit({ id, do: 'unlock', rope, lock });
    else commit({ id, do: 'lock', rope, stretches });
  };

  const startTightening = (rope: string): Tightening => {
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

  const cleanUp = (rope: string, onDone: (result: CleaningResult) => void) => {
    const before = scene;
    const looks = looksOf(before, part);
    if (isTidy(looks)) {
      onDone({ kind: 'tidy' });
      return;
    }
    const stepsBefore = steps;
    const hasPins = (looseRope(before.network, rope).pins ?? []).length > 0;
    /** The first attempt, if it helped a little. It is used if the second one is no better. */
    let partly: { readonly steps: readonly Step[]; readonly after: Looks } | undefined;
    const attempt = (anew: boolean) => {
      whenShown = () => {
        const after = looksOf(scene, part);
        const isSame = isSameKnot(before, scene, part);
        const helped = isSame && isBetter(after, looks);
        if (helped && (isTidy(after) || (anew && !partly))) {
          onDone({ kind: isTidy(after) ? 'cleaned' : 'partly', before: looks, after });
          return;
        }
        if (helped && !anew) partly = { steps, after };
        // Pinned rope would not stay where it is.
        if (!anew && !hasPins) {
          steps = stepsBefore;
          attempt(true);
          return;
        }
        steps = partly?.steps ?? stepsBefore;
        rebuild();
        if (partly) onDone({ kind: 'partly', before: looks, after: partly.after });
        else onDone({ kind: isSame ? 'stuck' : 'refused' });
      };
      commit({ id: `u${nextId}`, do: 'cleanUp', rope, ...(anew && { anew }) });
    };
    attempt(false);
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
      whenShown = undefined;
      thickness = value;
      forgetOthers();
      rebuild();
    },
    setStrands(choice) {
      whenShown = undefined;
      strands = { ...strands, ...choice };
      forgetOthers();
      rebuild();
    },
    reset() {
      whenShown = undefined;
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
        return grip.kind === 'end' ? startEnd(grip) : startPull(grip, at, mirror);
      };
      return recorded(start(), grip, at, mirror);
    },
    startTightening,
    cleanUp,
    togglePin,
    knots: (rope) => knotMarks(scene.network, part, rope),
    toggleLock,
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

function isSamePlace(a: SurfacePosition, b: SurfacePosition): boolean {
  return a.u === b.u && a.v === b.v && a.part === b.part;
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
