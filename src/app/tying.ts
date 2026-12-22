import type { SurfacePosition } from '../model/geometry.ts';
import { buildNetwork, type Network } from '../model/network.ts';
import { createStartingTie } from '../model/startingTie.ts';
import type { Crossing, Pull, Step, Tie } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { updateCrossings } from '../solver/crossings.ts';
import { layRopes, type RopeLine } from '../solver/layRopes.ts';
import { dragEnd, type Route, routeLength, routeTurns } from '../solver/route.ts';
import { settle } from '../solver/settle.ts';
import { stackRopes } from '../solver/stackRopes.ts';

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

export interface Tying {
  readonly scene: Scene;
  setThickness(thickness: number): void;
  reset(): void;
  /** `at` is the place along the section, from 0 to 1. */
  startDrag(grip: Grip, at: number, mirror: boolean): Drag;
}

/** Taking a section this close to where it is already held keeps that place. */
const SAME_PLACE = 0.15;

/** Holds the tie being made, and turns drags into steps. */
export function createTying(
  part: ShapePart,
  startThickness: number,
  onChange: (scene: Scene) => void,
): Tying {
  let thickness = startThickness;
  let steps: readonly Step[] = [];
  let nextId = 1;

  const tieWith = (extra: readonly Step[]): Tie => {
    const tie = createStartingTie(thickness);
    return { ...tie, steps: [...tie.steps, ...steps, ...extra] };
  };
  /** `from` only makes settling faster. Finished steps always start from the laid ropes. */
  const solve = (extra: readonly Step[], from?: readonly RopeLine[]) => {
    const network = buildNetwork(tieWith(extra));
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
    let route = looseRoute(scene.network, rope);
    let crossings: readonly Crossing[] =
      scene.network.sections.find((s) => s.rope === rope && s.route)?.crossings ?? [];
    let wasUnder: boolean | undefined;
    let step: Step | undefined;
    return {
      grip,
      moveTo(target, under = false) {
        const before = route.path;
        const dragged = dragEnd(part, route, target, total);
        route = dragged.route;
        const { path } = route;
        let unchanged = 0;
        while (unchanged < path.length - 1 && path[unchanged] === before[unchanged]) unchanged++;

        const id = `u${nextId}`;
        const uncrossed = buildNetwork(tieWith([{ id, do: 'wrap', rope, path }]));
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
        step = { id, do: 'wrap', rope, path, crossings };
        const network = buildNetwork(tieWith([step]));
        show({ network, flat, lines: stackRopes(network, part, flat) });
        const left = Math.max(0, total - routeLength(part, route));
        const wrap = { turns: routeTurns(route), left, under, blocked: met.blocked };
        return { taut: dragged.taut, settled: true, wrap };
      },
      finish: () => commit(step),
      cancel: rebuild,
    };
  };

  return {
    get scene() {
      return scene;
    },
    setThickness(value) {
      thickness = value;
      rebuild();
    },
    reset() {
      steps = [];
      rebuild();
    },
    startDrag: (grip, at, mirror) =>
      grip.kind === 'end' ? startWrap(grip) : startPull(grip, at, mirror),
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

function looseRoute(network: Network, rope: string): Route {
  const section = network.sections.find((s) => s.rope === rope && s.route);
  const start = network.nodes.get(section?.from ?? '')?.at;
  const end = network.nodes.get(section?.to ?? '')?.at;
  if (!section?.route || !start || !end) throw new Error(`Rope "${rope}" has no loose end`);
  return { start, path: [...section.route, end] };
}
