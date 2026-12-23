/**
 * Ties classical knots with the red rope, tightens them twice, and measures what comes out.
 *
 *   npm run knots                 all knots, about a minute
 *   npm run knots -- "cow hitch"  one of them
 *   npm run knots -- --pictures   also saves pictures in `reports/knots`
 *
 * The details go to `reports/knots.json`. `KNOTS.md` and the pictures in `docs/knots` are a record of the
 * older way of tightening, which is gone.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { howTied } from '../src/app/knotIdentity.ts';
import { CLASSICAL, cylinder, tighten, wrapAlong } from '../src/app/knotRoutes.ts';
import { howRopesAreTied } from '../src/app/strandIdentity.ts';
import { deepest, strandsOnScreen } from '../src/app/strandLooks.ts';
import { createTying, type Scene, solveTie } from '../src/app/tying.ts';
import { STRAND_CHOICES } from '../src/model/startingTie.ts';
import { ROPE_THICKNESS, type Tie } from '../src/model/tie.ts';
import { type Picture, savePictures } from './knotPictures.ts';

interface Case {
  readonly knot: string;
  readonly strands: string;
  readonly thickness: number;
}

/** After the first press of Tighten, or after the second. */
interface Look {
  /** Still the knot that was tied. */
  readonly tied: boolean;
  /** Deepest place where a strand cuts into another, in parts of a strand. */
  readonly overlap: number;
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
  const drawn = howTied(tying.scene, cylinder);
  const look = ({ scene }: { scene: Scene }): Look => {
    const now = howRopesAreTied(scene, cylinder);
    return {
      // A cow hitch that slipped off only shows in the number of crossings.
      tied:
        now.own.join() === `${drawn.own}` &&
        now.around === drawn.around &&
        howTied(scene, cylinder).crossings >= fewest,
      overlap: deepest(strandsOnScreen(scene, cylinder)),
    };
  };
  const looks: Look[] = [];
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
  const looksAt = (press: number) => own.map((r) => r.looks[press] as Look);
  const tied = (press: number) =>
    `${looksAt(press).filter((look) => look.tied).length}/${own.length}`;
  const overlap = (press: number) => {
    const values = looksAt(press).map((look) => look.overlap);
    return `${percent(Math.min(...values))}-${percent(Math.max(...values))}`;
  };
  return [
    knot.padEnd(36),
    tied(0).padEnd(8),
    tied(1).padEnd(8),
    overlap(0).padEnd(10),
    overlap(1).padEnd(10),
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
  console.log(`${'knot'.padEnd(36)} tight    again    overlap    again      2nd press`);
  for (const knot of knots) console.log(describe(knot, results));
  const replay = Math.max(...results.map((r) => r.replay));
  console.log(`\nRepeating all steps gives the same to ${replay.toExponential(1)} cm.`);
  if (process.argv.includes('--pictures')) {
    await savePictures(
      'reports/knots',
      new Map(knots.map((knot) => [knot, picturesOf(knot, results)])),
    );
  }
  console.log(`${results.length} cases in ${((performance.now() - started) / 1000).toFixed(0)} s`);
} else {
  parentPort?.on('message', (job: Case) => parentPort?.postMessage(measure(job)));
}
