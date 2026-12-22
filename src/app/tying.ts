import type { SurfacePosition } from '../model/geometry.ts';
import { buildNetwork, type Network } from '../model/network.ts';
import { createStartingTie } from '../model/startingTie.ts';
import type { Pull, Step, Tie } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { layRopes, type RopeLine } from '../solver/layRopes.ts';
import { dragEnd, type Route, routeLength, routeTurns } from '../solver/route.ts';
import { settle } from '../solver/settle.ts';
import { stackRopes } from '../solver/stackRopes.ts';

/** What is on screen: the result of a tie's steps, possibly with an unfinished one. */
export interface Scene {
  readonly network: Network;
  readonly lines: readonly RopeLine[];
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
  readonly wrap?: { readonly turns: number; readonly left: number };
}

/** One drag, from taking the rope to letting go. */
export interface Drag {
  readonly grip: Grip;
  moveTo(target: SurfacePosition): DragState;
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
    return { ...result, network, lines: stackRopes(network, part, result.lines) };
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
        const next = solve([step], scene.lines);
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
    const others = scene.lines;
    let route = looseRoute(scene.network, rope);
    let step: Step | undefined;
    return {
      grip,
      moveTo(target) {
        const dragged = dragEnd(part, route, target, total);
        route = dragged.route;
        step = { id: `u${nextId}`, do: 'wrap', rope, path: route.path };
        const network = buildNetwork(tieWith([step]));
        const lines = layRopes(network, part).map((line) =>
          isLoose(network, line.rope) ? line : find(others, line.rope),
        );
        show({ network, lines: stackRopes(network, part, lines) });
        const left = Math.max(0, total - routeLength(part, route));
        return { taut: dragged.taut, settled: true, wrap: { turns: routeTurns(route), left } };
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
