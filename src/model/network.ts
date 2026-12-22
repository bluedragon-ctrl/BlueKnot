import type { SurfacePosition } from './geometry.ts';
import type { KnotStep, PlaceStep, RopeSpec, Tie } from './tie.ts';

/** A point where something happens to one or more ropes. */
export interface NetworkNode {
  readonly id: string;
  readonly kind: 'anchor' | 'knot';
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
}

export interface Network {
  readonly ropes: ReadonlyMap<string, RopeSpec>;
  readonly nodes: ReadonlyMap<string, NetworkNode>;
  /** In order along each rope. */
  readonly sections: readonly Section[];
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

/** Carries out the steps of a tie and returns the resulting rope network. */
export function buildNetwork(tie: Tie): Network {
  const ropes = new Map(tie.ropes.map((rope) => [rope.id, rope]));
  const nodes = new Map<string, NetworkNode>();
  const sectionsByRope = new Map<string, Section[]>();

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
      addNode(step.id, { id, kind: 'anchor', at, ropes: [step.rope] });
      return id;
    });
    sectionsByRope.set(
      step.rope,
      ids.slice(1).map((to, i) => ({ rope: step.rope, from: ids[i] as string, to, slack: 0 })),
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
    }
    addNode(step.id, { id: step.node, kind: 'knot', at: step.at, ropes: step.ropes });
    for (const rope of step.ropes) {
      const sections = sectionsByRope.get(rope) as Section[];
      const last = sections.pop() as Section;
      sections.push({ ...last, to: step.node, slack }, { ...last, from: step.node });
    }
  };

  for (const step of tie.steps) {
    if (step.do === 'place') place(step);
    else knot(step);
  }
  return { ropes, nodes, sections: [...sectionsByRope.values()].flat() };
}
