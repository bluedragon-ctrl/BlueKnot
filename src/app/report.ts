import type { SurfacePosition, Vec3 } from '../model/geometry.ts';
import type { Network } from '../model/network.ts';
import { strandChoice } from '../model/startingTie.ts';
import type { Crossing, Step, Tie } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { type Findings, inspectRopes } from '../solver/inspect.ts';
import type { RopeLine } from '../solver/layRopes.ts';
import type { LooseCache } from '../solver/looseRopes.ts';
import { createTying, type DragRecord, type Scene, solveTie, type Tying } from './tying.ts';

/**
 * What the user saw, so that a problem can be repeated and measured elsewhere.
 *
 * A report belongs to the app version that made it. It is not a way to save ties: other versions
 * may calculate something else from the same steps, or not know them.
 */
export interface ProblemReport {
  readonly format: 'blueknot-report';
  readonly version: 1;
  readonly app: { readonly version: string; readonly build: string; readonly backend: string };
  readonly note: string;
  /** The place the user marked. */
  readonly spot?: Spot;
  /** Where the user looked from, towards the middle of the object. */
  readonly eye: Vec3;
  readonly tie: Tie;
  /** The ropes on screen. Only for comparing with a replay, as the steps say everything else. */
  readonly ropes: readonly SeenRope[];
  readonly lastDrag?: DragRecord;
  /** The view with the mark, as a data URL. */
  readonly picture: string;
}

export interface Spot {
  readonly at: SurfacePosition;
  readonly point: Vec3;
  /** Missing when the marked place is beside all ropes. */
  readonly rope?: string;
}

interface SeenRope {
  readonly rope: string;
  /** x, y, z of each point in turn. */
  readonly points: readonly number[];
  readonly crossings: readonly Crossing[];
}

export type ReportDetails = Pick<ProblemReport, 'app' | 'note' | 'spot' | 'eye' | 'picture'>;

export function createReport(tying: Tying, details: ReportDetails): ProblemReport {
  const { tie, scene, lastDrag } = tying;
  return {
    format: 'blueknot-report',
    version: 1,
    ...details,
    tie,
    ropes: seenRopes(scene),
    ...(lastDrag && { lastDrag }),
  };
}

export function parseReport(text: string): ProblemReport {
  const report = JSON.parse(text) as Partial<ProblemReport> | null;
  if (report?.format !== 'blueknot-report') throw new Error('This is not a BlueKnot report');
  if (report.version !== 1) throw new Error(`Unknown report version ${report.version}`);
  return report as ProblemReport;
}

export interface Stage extends Findings {
  /** Missing for the ropes before the user did anything. */
  readonly step?: Step;
  readonly crossings: readonly Crossing[];
}

export interface Replay {
  /** The ropes at the start and after each of the user's steps. */
  readonly stages: readonly Stage[];
  /** Furthest any rope point is from where the user saw it, in centimetres. */
  readonly difference: number;
  readonly sameCrossings: boolean;
}

/** Repeats everything the user did, and inspects the ropes after each step. */
export function replayReport({ tie, ropes }: ProblemReport, part: ShapePart): Replay {
  const cache: LooseCache = new Map();
  const first = tie.steps.length - userSteps(tie).length;
  const stages: Stage[] = [];
  let scene: Scene | undefined;
  for (let count = first; count <= tie.steps.length; count++) {
    scene = solveTie({ ...tie, steps: tie.steps.slice(0, count) }, part, cache);
    const step = count > first ? tie.steps[count - 1] : undefined;
    stages.push({ ...inspectScene(scene, part), ...(step && { step }) });
  }
  const replayed = scene ? seenRopes(scene) : [];
  return {
    stages,
    difference: largestDifference(ropes, replayed),
    sameCrossings: ropes.every(({ rope, crossings }) => {
      const other = replayed.find((r) => r.rope === rope)?.crossings;
      return other?.length === crossings.length && crossings.every((c, i) => isSame(c, other[i]));
    }),
  };
}

export interface DragMoment extends Findings {
  /** Number of the mouse move, from 1. */
  readonly move: number;
}

/** More moments than this take long to inspect and show nothing new. */
const MOST_MOMENTS = 150;

/** Repeats the last drag, and inspects moments spread evenly over it. */
export function replayDrag(
  drag: DragRecord,
  part: ShapePart,
  onChange: (scene: Scene) => void = () => {},
): DragMoment[] {
  const thickness = drag.tie.ropes[0]?.thickness;
  if (thickness === undefined) return [];
  const tying = createTying(
    part,
    thickness,
    onChange,
    userSteps(drag.tie),
    strandChoice(drag.tie),
    {
      in3D: drag.tie.in3D ?? false,
    },
  );
  const held = tying.startDrag(drag.grip, drag.at, drag.mirror);
  const every = Math.ceil(drag.moves.length / MOST_MOMENTS);
  return drag.moves.flatMap(({ to, under, stop }, i) => {
    held.moveTo(to, under, stop);
    if (i % every !== 0 && i !== drag.moves.length - 1) return [];
    return [{ move: i + 1, ...inspectRopes(tying.scene.network, tying.scene.lines, part) }];
  });
}

/** Every tie starts with placed and knotted ropes. What comes after is what the user did. */
function userSteps(tie: Tie): readonly Step[] {
  return tie.steps.filter((step) => step.do !== 'place' && step.do !== 'knot');
}

function inspectScene({ network, lines }: Scene, part: ShapePart): Omit<Stage, 'step'> {
  const crossings = network.sections.flatMap((section) => section.crossings ?? []);
  return { ...inspectRopes(network, lines, part), crossings };
}

function seenRopes({ network, lines }: Scene): SeenRope[] {
  return lines.map(({ rope, points }) => ({
    rope,
    points: [...points],
    crossings: crossingsOf(network, rope),
  }));
}

/** The last digits of a place can differ between browsers. What is on top cannot. */
function isSame(a: Crossing, b: Crossing | undefined): boolean {
  if (!b || a.rope !== b.rope || a.under !== b.under) return false;
  return Math.abs(a.at - b.at) < 1e-6 && Math.abs((a.with ?? 0) - (b.with ?? 0)) < 1e-6;
}

function crossingsOf(network: Network, rope: string): readonly Crossing[] {
  return network.sections.find((s) => s.rope === rope && s.route)?.crossings ?? [];
}

function largestDifference(
  seen: readonly SeenRope[],
  replayed: readonly Pick<RopeLine | SeenRope, 'rope' | 'points'>[],
): number {
  let largest = 0;
  for (const { rope, points } of seen) {
    const other = replayed.find((r) => r.rope === rope)?.points;
    if (other?.length !== points.length) return Number.POSITIVE_INFINITY;
    for (let i = 0; i < points.length; i += 3) {
      const [dx, dy, dz] = [0, 1, 2].map(
        (k) => (points[i + k] as number) - (other[i + k] as number),
      ) as [number, number, number];
      largest = Math.max(largest, Math.hypot(dx, dy, dz));
    }
  }
  return largest;
}
