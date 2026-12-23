/**
 * Ties classical knots with the red rope, tightens them twice, and measures what comes out.
 *
 *   npm run knots                 all knots, about a minute
 *   npm run knots -- "cow hitch"  one of them
 *   npm run knots -- --pictures   also saves pictures in `docs/knots`
 *
 * The details go to `reports/knots.json`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { howTied, isStillTied } from '../src/app/knotIdentity.ts';
import { CLASSICAL, cylinder, tighten, wrapAlong } from '../src/app/knotRoutes.ts';
import { createTying, type Scene, solveTie } from '../src/app/tying.ts';
import { STRAND_CHOICES } from '../src/model/startingTie.ts';
import { ROPE_THICKNESS, type Tie } from '../src/model/tie.ts';
import { inspectRopes } from '../src/solver/inspect.ts';
import { type Picture, savePictures } from './knotPictures.ts';

interface Case {
  readonly knot: string;
  readonly strands: string;
  readonly thickness: number;
}

/** After tying, after the first press of Tighten, or after the second. */
interface Look {
  /** Still the knot that was tied. */
  readonly tied: boolean;
  /** Crossings of the red rope with itself. */
  readonly own: number;
  /** Deepest place where the red rope cuts into itself, and into others, in parts of a strand. */
  readonly self: number;
  readonly others: number;
  readonly wrongOrder: number;
}

interface Result extends Case {
  readonly looks: readonly Look[];
  /** Rope taken out by each press, in centimetres. */
  readonly out: readonly number[];
  /** Furthest a rope point is from there when all steps are repeated, in centimetres. */
  readonly replay: number;
  readonly seconds: number;
  readonly ties: readonly Tie[];
  /** What is on screen each time. */
  readonly scenes: readonly Scene[];
}

function measure({ knot, strands, thickness }: Case): Result {
  const started = performance.now();
  const { line, own, fewest = own } = CLASSICAL[knot] as (typeof CLASSICAL)[string];
  const tying = createTying(cylinder, thickness, () => {}, [], STRAND_CHOICES[strands]);
  wrapAlong(tying, line);
  const tied = howTied(tying.scene, cylinder);
  const look = ({ scene }: { scene: Scene }): Look => {
    const { overlaps, wrongOrder } = inspectRopes(scene.network, scene.lines, cylinder);
    const deepest = (isSelf: boolean) =>
      Math.max(
        0,
        ...overlaps
          .filter(({ between: [a, b] }) => (a === 'P' && b === 'P') === isSelf)
          .map(({ depth }) => depth),
      );
    const now = howTied(scene, cylinder);
    return {
      tied: isStillTied(now, tied, fewest),
      own: now.crossings,
      self: deepest(true),
      others: deepest(false),
      wrongOrder: wrongOrder.length,
    };
  };
  const looks = [look(tying)];
  const ties = [tying.tie];
  const scenes = [tying.scene];
  const out: number[] = [];
  for (let press = 0; press < 2; press++) {
    out.push(tighten(tying, 5000, EACH).amount);
    looks.push(look(tying));
    ties.push(tying.tie);
    scenes.push(tying.scene);
  }
  const { lines } = solveTie(tying.tie, cylinder, new Map());
  const away = lines.flatMap(({ points }, i) => {
    const seen = tying.scene.lines[i]?.points;
    if (seen?.length !== points.length) return [Number.POSITIVE_INFINITY];
    return [...points].map((x, k) => Math.abs(x - (seen[k] as number)));
  });
  const seconds = (performance.now() - started) / 1000;
  const replay = away.reduce((a, b) => Math.max(a, b), 0);
  return { knot, strands, thickness, looks, out, replay, seconds, ties, scenes };
}

/** Rope taken out in one go, in centimetres. The result does not depend on it. */
const EACH = 5;

/** Runs all cases, several at once. Leaves some processors for the rest of the computer. */
function measureAll(cases: readonly Case[]): Promise<Result[]> {
  // Around the object takes longest, and thick rope longer than thin. Long ones go first.
  const cost = ({ knot, thickness }: Case) => (knot.includes('object') ? 3 : 1) * (1 + thickness);
  const waiting = [...cases].sort((a, b) => cost(b) - cost(a));
  const results: Result[] = [];
  const count = Math.min(waiting.length, Math.max(1, availableParallelism() - 3));
  return new Promise((resolve, reject) => {
    for (let i = 0; i < count; i++) {
      const worker = new Worker(new URL(import.meta.url));
      const next = () => {
        const job = waiting.shift();
        if (job) worker.postMessage(job);
        else void worker.terminate();
      };
      worker.on('error', reject);
      worker.on('message', (result: Result) => {
        results.push(result);
        if (results.length === cases.length) resolve(results);
        next();
      });
      next();
    }
  });
}

const percent = (value: number) => `${Math.round(value * 100)}%`;

function describe(knot: string, results: readonly Result[]): string {
  const own = results.filter((r) => r.knot === knot);
  const count = (press: number, is: (look: Look) => boolean) =>
    `${own.filter((r) => is(r.looks[press] as Look)).length}/${own.length}`;
  const range = (value: (look: Look) => number) => {
    const values = own.map((r) => value(r.looks[1] as Look));
    return `${percent(Math.min(...values))}-${percent(Math.max(...values))}`;
  };
  return [
    knot.padEnd(36),
    count(0, (l) => l.tied).padEnd(8),
    count(1, (l) => l.tied).padEnd(8),
    count(2, (l) => l.tied).padEnd(8),
    range((l) => l.self).padEnd(10),
    range((l) => l.others).padEnd(10),
    count(1, (l) => l.wrongOrder > 0).padEnd(8),
    `${Math.max(...own.map((r) => r.out[1] as number)).toFixed(1)} cm`,
  ].join(' ');
}

/** Before and after tightening, for doubled ropes of every thickness and for single ones. */
function picturesOf(knot: string, results: readonly Result[]): Picture[] {
  const { min, mid, max } = ROPE_THICKNESS;
  const views = [
    ['doubled', mid, 0, 'as tied'],
    ['doubled', min, 1, 'tight'],
    ['doubled', mid, 1, 'tight'],
    ['doubled', max, 1, 'tight'],
    ['single', mid, 1, 'tight'],
    ['doubled', mid, 2, 'tightened again'],
  ] as const;
  return views.map(([strands, thickness, press, what]) => {
    const result = results.find(
      (r) => r.knot === knot && r.strands === strands && r.thickness === thickness,
    ) as Result;
    const label = `${what}, ${strands} ${thickness * 10} mm`;
    // Where a knot came undone, the picture shows the place where it was.
    const around = result.scenes[Math.min(press, 1)] as Scene;
    return { label, scene: result.scenes[press] as Scene, around };
  });
}

if (isMainThread) {
  const chosen = process.argv.slice(2).filter((word) => word !== '--pictures');
  const knots = Object.keys(CLASSICAL).filter((k) => chosen.length === 0 || chosen.includes(k));
  const cases = knots.flatMap((knot) =>
    Object.keys(STRAND_CHOICES).flatMap((strands) =>
      Object.values(ROPE_THICKNESS).map((thickness) => ({ knot, strands, thickness })),
    ),
  );
  const started = performance.now();
  const results = await measureAll(cases);
  const order = (r: Case) =>
    cases.findIndex(
      (c) => c.knot === r.knot && c.strands === r.strands && c.thickness === r.thickness,
    );
  results.sort((a, b) => order(a) - order(b));
  mkdirSync('reports', { recursive: true });
  writeFileSync('reports/knots.json', JSON.stringify(results.map(({ scenes, ...rest }) => rest)));
  console.log(
    `${'knot'.padEnd(36)} drawn    tight    again    in itself  in others  wrong    2nd press`,
  );
  for (const knot of knots) console.log(describe(knot, results));
  const replay = Math.max(...results.map((r) => r.replay));
  console.log(`\nRepeating all steps gives the same to ${replay.toExponential(1)} cm.`);
  if (process.argv.includes('--pictures')) {
    await savePictures(
      'docs/knots',
      new Map(knots.map((knot) => [knot, picturesOf(knot, results)])),
    );
  }
  console.log(`${results.length} cases in ${((performance.now() - started) / 1000).toFixed(0)} s`);
} else {
  parentPort?.on('message', (job: Case) => parentPort?.postMessage(measure(job)));
}
