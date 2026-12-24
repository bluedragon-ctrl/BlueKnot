import type { SurfacePosition, Vec3 } from './geometry.ts';
import type {
  CleanUpStep,
  Crossing,
  KnotStep,
  LockStep,
  MoveStep,
  Passing,
  PinStep,
  PlaceStep,
  Pull,
  PullEndStep,
  PullStep,
  RopeSpec,
  Stretch,
  Tie,
  TightenStep,
  UnlockStep,
  UnpinStep,
  WrapStep,
} from './tie.ts';

/** A point where something happens to one or more ropes. */
export interface NetworkNode {
  readonly id: string;
  readonly kind: 'anchor' | 'knot' | 'end';
  readonly at: SurfacePosition;
  /** Ropes meeting here, from left to right. */
  readonly ropes: readonly string[];
}

/** The rope between two neighbouring nodes. */
export interface Section {
  readonly rope: string;
  readonly from: string;
  readonly to: string;
  /** Extra rope beyond the shortest path, in centimetres. */
  readonly slack: number;
  /** Set when the section ends in a loose end: the places it passes on its way there. */
  readonly route?: readonly SurfacePosition[];
  /** Where a loose end passes over or under other ropes. */
  readonly crossings?: readonly Crossing[];
  /** Stretches of a loose end that tightening leaves alone. The solver works these out. */
  readonly pins?: readonly Pin[];
  /** How a loose end lies in space, where it was tightened. The solver works this out. */
  readonly space?: InSpace;
  /** What happened to the loose end after that, in order. The solver works these out. */
  readonly changes?: readonly LooseChange[];
  /** Where the end was before those changes. */
  readonly laidEnd?: SurfacePosition | undefined;
}

/**
 * Where the centre of each strand is, for every place of a path, counted as in `Crossing`: 0 is the
 * last fixed point. Missing where the rope just lies on the surface, or on ropes below it.
 */
export type InSpace = readonly (readonly Vec3[] | undefined)[];

export type LooseChange =
  | {
      readonly kind: 'tighten';
      readonly amount: number;
      /** As in `TightenStep`. */
      readonly rounds?: number | undefined;
      readonly tight?: boolean | undefined;
      /** Pulls made before this, as they decide where the other ropes were. */
      readonly pulls: readonly Pull[];
    }
  | {
      readonly kind: 'cleanUp';
      /** As in `CleanUpStep`. */
      readonly anew: boolean;
      /** As for tightening. */
      readonly pulls: readonly Pull[];
    }
  | {
      readonly kind: 'pullEnd';
      readonly hand: PullEndStep['hand'];
      /** As for tightening. */
      readonly pulls: readonly Pull[];
    }
  | {
      readonly kind: 'move';
      readonly at: number;
      readonly to: SurfacePosition;
      readonly passing: readonly Passing[];
      /** As for tightening. */
      readonly pulls: readonly Pull[];
    }
  | {
      readonly kind: 'continue';
      readonly after: number;
      readonly path: readonly SurfacePosition[];
      readonly crossings: readonly Crossing[];
    }
  | { readonly kind: 'pin'; readonly from: number; readonly to: number }
  | { readonly kind: 'unpin'; readonly at: number }
  | { readonly kind: 'lock'; readonly id: string; readonly stretches: readonly Stretch[] }
  | { readonly kind: 'unlock'; readonly lock: string };

/** A pinned stretch of a loose rope, from one place of its path to another, as in `Crossing`. */
export interface Pin {
  readonly from: number;
  readonly to: number;
  /** Set when it holds part of a locked knot: the step that locked it. */
  readonly lock?: string;
}

export interface Network {
  readonly ropes: ReadonlyMap<string, RopeSpec>;
  readonly nodes: ReadonlyMap<string, NetworkNode>;
  /** In order along each rope. */
  readonly sections: readonly Section[];
  /** At most one for each section, with mirrored pulls written out. */
  readonly pulls: readonly Pull[];
  /** Sections held open by a tightened rope. The solver works these out. */
  readonly openings?: readonly Opening[];
}

/** A section as a hooked rope left it when it was tightened. A result, never stored in a tie. */
export interface Opening {
  readonly rope: string;
  readonly between: readonly [from: string, to: string];
  /** x, y, z of each point of the section, with both ends. */
  readonly points: Float64Array;
  /** The centres of its strands, with as many points, where it was tightened. */
  readonly space?: readonly Float64Array[];
  /** The user's pull on this section at that time. A different one replaces the opening. */
  readonly pull: Pull | undefined;
  /** Place along the tightened rope's path after which it no longer holds this section. */
  readonly until: number;
}

/** A step that cannot be carried out. The tie is valid up to the step before it. */
export class StepError extends Error {
  readonly stepId: string;

  constructor(stepId: string, message: string) {
    super(`Step ${stepId}: ${message}`);
    this.name = 'StepError';
    this.stepId = stepId;
  }
}

type LooseStep =
  | WrapStep
  | TightenStep
  | CleanUpStep
  | PullEndStep
  | MoveStep
  | PinStep
  | UnpinStep
  | LockStep
  | UnlockStep;

/** Carries out the steps of a tie and returns the resulting rope network. */
export function buildNetwork(tie: Tie): Network {
  const ropes = new Map(tie.ropes.map((rope) => [rope.id, rope]));
  const nodes = new Map<string, NetworkNode>();
  const sectionsByRope = new Map<string, Section[]>();
  const pulls = new Map<string, Pull>();

  const addNode = (stepId: string, node: NetworkNode) => {
    if (nodes.has(node.id)) throw new StepError(stepId, `node "${node.id}" already exists`);
    nodes.set(node.id, node);
  };

  const place = (step: PlaceStep) => {
    if (!ropes.has(step.rope)) throw new StepError(step.id, `unknown rope "${step.rope}"`);
    if (sectionsByRope.has(step.rope)) {
      throw new StepError(step.id, `rope "${step.rope}" is already placed`);
    }
    if (step.path.length < 2) throw new StepError(step.id, 'a path needs at least two points');

    const ids = step.path.map((at, i) => {
      const id = `${step.id}.${i}`;
      const kind = step.loose && i === step.path.length - 1 ? 'end' : 'anchor';
      addNode(step.id, { id, kind, at, ropes: [step.rope] });
      return id;
    });
    sectionsByRope.set(
      step.rope,
      ids.slice(1).map((to, i) => {
        const section = { rope: step.rope, from: ids[i] as string, to, slack: 0 };
        return nodes.get(to)?.kind === 'end' ? { ...section, route: [] } : section;
      }),
    );
  };

  const knot = (step: KnotStep) => {
    if (step.ropes.length < 2 || new Set(step.ropes).size !== step.ropes.length) {
      throw new StepError(step.id, 'a knot joins two or more different ropes');
    }
    const slack = step.slack ?? 0;
    if (!(slack >= 0)) throw new StepError(step.id, 'slack cannot be negative');
    for (const rope of step.ropes) {
      if (!sectionsByRope.has(rope)) throw new StepError(step.id, `rope "${rope}" is not placed`);
      const last = sectionsByRope.get(rope)?.at(-1) as Section;
      if (last.route) throw new StepError(step.id, `rope "${rope}" has a loose end`);
      if (pulls.has(sectionKey(last))) {
        throw new StepError(step.id, `the last section of rope "${rope}" is already pulled`);
      }
    }
    addNode(step.id, { id: step.node, kind: 'knot', at: step.at, ropes: step.ropes });
    for (const rope of step.ropes) {
      const sections = sectionsByRope.get(rope) as Section[];
      const last = sections.pop() as Section;
      sections.push({ ...last, to: step.node, slack }, { ...last, from: step.node });
    }
  };

  const pull = (step: PullStep) => {
    const { rope, between, at, to } = step;
    const own = { rope, between, at, to };
    const all = step.mirror ? [own, mirrored(step, nodes)] : [own];
    for (const one of all) {
      const [from, end] = one.between;
      const exists = sectionsByRope.get(one.rope)?.some((s) => s.from === from && s.to === end);
      if (!exists) {
        throw new StepError(
          step.id,
          `rope "${one.rope}" has no section between "${from}" and "${end}"`,
        );
      }
      if (!(at >= 0 && at <= 1)) throw new StepError(step.id, 'a pull must be between 0 and 1');
      pulls.set(sectionKey({ rope: one.rope, from, to: end }), one);
    }
  };

  const looseEnd = (step: LooseStep) => {
    const sections = sectionsByRope.get(step.rope);
    const last = sections?.at(-1);
    if (!sections || !last?.route) {
      throw new StepError(step.id, `rope "${step.rope}" has no loose end`);
    }
    const change = (section: Partial<Section>) => {
      sections[sections.length - 1] = { ...last, ...section };
    };
    return { last, change };
  };

  const wrap = (step: WrapStep) => {
    const { last, change } = looseEnd(step);
    const { path, crossings = [], after } = step;
    const at = path.at(-1);
    if (!at) throw new StepError(step.id, 'a path needs at least one point');
    const before = (nodes.get(last.to) as NetworkNode).at;
    nodes.set(last.to, { ...(nodes.get(last.to) as NetworkNode), at });
    if (after === undefined) {
      change({ route: path.slice(0, -1), crossings, changes: [], laidEnd: undefined });
      return;
    }
    if (!(after >= 0)) throw new StepError(step.id, 'a path cannot continue before the start');
    const next: LooseChange = { kind: 'continue', after, path, crossings };
    change({ changes: [...(last.changes ?? []), next], laidEnd: last.laidEnd ?? before });
  };

  const changeLoose = (step: Exclude<LooseStep, WrapStep>, next: LooseChange) => {
    const { last, change } = looseEnd(step);
    // The end can move again later, so the first change remembers where it was.
    const laidEnd = last.laidEnd ?? (nodes.get(last.to) as NetworkNode).at;
    change({ changes: [...(last.changes ?? []), next], laidEnd });
  };

  const tighten = (step: TightenStep) => {
    const { amount, rounds, tight } = step;
    if (!(amount >= 0)) throw new StepError(step.id, 'the amount cannot be negative');
    changeLoose(step, { kind: 'tighten', amount, rounds, tight, pulls: [...pulls.values()] });
  };

  const cleanUp = (step: CleanUpStep) => {
    changeLoose(step, { kind: 'cleanUp', anew: step.anew ?? false, pulls: [...pulls.values()] });
  };

  const pullEnd = (step: PullEndStep) => {
    const { hand } = step;
    if (hand.length === 0) throw new StepError(step.id, 'the hand needs at least one place');
    changeLoose(step, { kind: 'pullEnd', hand, pulls: [...pulls.values()] });
    // The end can stop short of the hand. Working out the ropes puts it where it really is.
  };

  const move = (step: MoveStep) => {
    const { at, to, passing = [] } = step;
    if (!(at >= 0)) throw new StepError(step.id, 'a place cannot be before the start');
    changeLoose(step, { kind: 'move', at, to, passing, pulls: [...pulls.values()] });
  };

  const pin = (step: PinStep) => {
    const { from, to } = step;
    if (!(from >= 0 && to >= from))
      throw new StepError(step.id, 'a pin cannot end before it starts');
    changeLoose(step, { kind: 'pin', from, to });
  };

  const unpin = (step: UnpinStep) => {
    if (!(step.at >= 0)) throw new StepError(step.id, 'a place cannot be before the start');
    changeLoose(step, { kind: 'unpin', at: step.at });
  };

  const lock = (step: LockStep) => {
    const { id, stretches } = step;
    if (stretches.length === 0 || stretches.some(({ from, to }) => !(from >= 0 && to >= from)))
      throw new StepError(id, 'a lock needs stretches that end after they start');
    changeLoose(step, { kind: 'lock', id, stretches });
  };

  const unlock = (step: UnlockStep) => {
    changeLoose(step, { kind: 'unlock', lock: step.lock });
  };

  for (const step of tie.steps) {
    if (step.do === 'place') place(step);
    else if (step.do === 'knot') knot(step);
    else if (step.do === 'pull') pull(step);
    else if (step.do === 'wrap') wrap(step);
    else if (step.do === 'move') move(step);
    else if (step.do === 'pullEnd') pullEnd(step);
    else if (step.do === 'cleanUp') cleanUp(step);
    else if (step.do === 'pin') pin(step);
    else if (step.do === 'unpin') unpin(step);
    else if (step.do === 'lock') lock(step);
    else if (step.do === 'unlock') unlock(step);
    else tighten(step);
  }
  return {
    ropes,
    nodes,
    sections: [...sectionsByRope.values()].flat(),
    pulls: [...pulls.values()],
  };
}

function sectionKey({ rope, from, to }: Pick<Section, 'rope' | 'from' | 'to'>): string {
  return JSON.stringify([rope, from, to]);
}

/** The same pull on the rope opposite in the knots, reflected in the line between them. */
function mirrored(step: PullStep, nodes: ReadonlyMap<string, NetworkNode>): Pull {
  const [from, to] = step.between.map((id) => nodes.get(id));
  const index = from?.ropes.indexOf(step.rope) ?? -1;
  const rope = from?.ropes[from.ropes.length - 1 - index];
  if (!from || !to || index < 0 || !rope || rope === step.rope) {
    throw new StepError(step.id, `rope "${step.rope}" has no opposite rope to mirror to`);
  }
  const across = to.at.u - from.at.u - Math.round(to.at.u - from.at.u);
  const u = 2 * (from.at.u + across * step.at) - step.to.u;
  return { rope, between: step.between, at: step.at, to: { ...step.to, u: u - Math.floor(u) } };
}
