/**
 * Ties classical knots as the app does, tightens them with the 3D experiment, and compares both.
 *
 *   npm run ropes3d                 all knots, about a minute
 *   npm run ropes3d -- "cow hitch"  one of them
 *   npm run ropes3d -- --pictures   also saves pictures in `docs/ropes3d`
 *
 * The details go to `reports/ropes3d.json`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { CLASSICAL, cylinder, tighten, wrapAlong } from '../../src/app/knotRoutes.ts';
import { createTying } from '../../src/app/tying.ts';
import { STRAND_CHOICES } from '../../src/model/startingTie.ts';
import { ROPE_THICKNESS } from '../../src/model/tie.ts';
import { type Picture, savePictures } from '../knotPictures.ts';
import { deepest, liftThin, sceneOf, sharpest, strandsNow, strandsOf } from './lift.ts';
import { Ropes } from './solver.ts';
import { howStrandsAreTied, isSame, middleOf } from './tied.ts';

interface Case {
  readonly knot: string;
  readonly strands: string;
  readonly thickness: number;
}

/** Overlap in parts of a strand, and the sharpest bend as a radius in thicknesses. */
interface Look {
  readonly overlap: number;
  readonly bend: number;
}

interface Result extends Case {
  readonly today: Look;
  readonly now: Look;
  /** Deepest overlap at any time while tightening, looked at every 50 rounds. */
  readonly worst: number;
  readonly tied: boolean;
  /** Nothing more came out before the limit was reached. */
  readonly done: boolean;
  readonly rounds: number;
  readonly seconds: number;
  /** Rope taken out of all strands, in centimetres. */
  readonly out: number;
  readonly pictures: readonly Picture[];
}

const MOST_ROUNDS = 5000;
/** Rounds between two looks at the ropes. */
const EACH = 50;

function measure({ knot, strands, thickness }: Case): Result {
  const { line } = CLASSICAL[knot] as (typeof CLASSICAL)[string];
  const tying = createTying(cylinder, thickness, () => {}, [], STRAND_CHOICES[strands]);
  wrapAlong(tying, line);
  const start = liftThin(tying.tie, cylinder, true);
  const before = howStrandsAreTied(start, cylinder);
  const ropes = new Ropes(start, cylinder);
  const full = ropes.length;
  let rounds = 0;
  let time = 0;
  let worst = 0;
  let calm = 0;
  let last = full;
  let tied = true;
  while (rounds < MOST_ROUNDS && calm < 3) {
    const started = performance.now();
    for (let i = 0; i < EACH; i++) ropes.round(0.4);
    time += performance.now() - started;
    rounds += EACH;
    if (ropes.grown) {
      const seen = strandsNow(ropes);
      worst = Math.max(worst, deepest(seen));
      tied &&= isSame(howStrandsAreTied(seen, cylinder), before);
    }
    calm = ropes.grown && last - ropes.length < 0.1 ? calm + 1 : 0;
    last = ropes.length;
  }
  tighten(tying, 5000, 5);
  const today = strandsOf(tying.scene, cylinder);
  const now = strandsNow(ropes);
  const look = (seen: typeof now): Look => ({ overlap: deepest(seen), bend: sharpest(seen) });
  const what = `${strands} ${thickness * 10} mm`;
  return {
    ...{ knot, strands, thickness, worst, tied, rounds },
    today: look(today),
    now: look(now),
    done: calm >= 3,
    seconds: time / 1000,
    out: full - ropes.length,
    pictures: [
      { label: `today, ${what}`, scene: tying.scene, around: tying.scene },
      {
        label: `in 3D, ${what}`,
        scene: sceneOf(now, tying.scene),
        around: middleOf(now, cylinder),
      },
    ],
  };
}

/** Runs all cases, several at once. Leaves some processors for the rest of the computer. */
function measureAll(cases: readonly Case[]): Promise<Result[]> {
  const waiting = [...cases].sort((a, b) => a.thickness - b.thickness);
  const results: Result[] = [];
  const count = Math.min(waiting.length, Math.max(1, availableParallelism() - 4));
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

const percent = (value: number) => `${(value * 100).toFixed(value < 0.1 ? 1 : 0)}%`;

function describe(knot: string, own: readonly Result[]): string {
  const count = (is: (result: Result) => boolean) => `${own.filter(is).length}/${own.length}`;
  const range = (value: (result: Result) => number, show = percent) =>
    `${show(Math.min(...own.map(value)))}-${show(Math.max(...own.map(value)))}`;
  const seconds = (value: number) => value.toFixed(1);
  return [
    knot.padEnd(36),
    count((r) => r.tied).padEnd(7),
    count((r) => r.done).padEnd(7),
    range((r) => r.today.overlap).padEnd(13),
    range((r) => r.now.overlap).padEnd(13),
    percent(Math.max(...own.map((r) => r.worst))).padEnd(7),
    range((r) => r.today.bend, seconds).padEnd(9),
    range((r) => r.now.bend, seconds).padEnd(9),
    `${range((r) => r.seconds, seconds)} s`,
  ].join(' ');
}

/** Shown for each knot: thickness and strands. */
const SHOWN = [
  ['single', ROPE_THICKNESS.mid],
  ['doubled', ROPE_THICKNESS.min],
  ['doubled', ROPE_THICKNESS.max],
] as const;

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
  mkdirSync('reports', { recursive: true });
  const plain = results.map(({ pictures, ...rest }) => rest);
  writeFileSync('reports/ropes3d.json', JSON.stringify(plain));
  console.log(
    `${'knot'.padEnd(36)} tied    done    today         in 3D         worst   bends     in 3D     time`,
  );
  for (const knot of knots) {
    console.log(
      describe(
        knot,
        results.filter((r) => r.knot === knot),
      ),
    );
  }
  if (process.argv.includes('--pictures')) {
    const rows = knots.map((knot) => {
      const row = SHOWN.flatMap(
        ([strands, thickness]) =>
          results.find((r) => r.knot === knot && r.strands === strands && r.thickness === thickness)
            ?.pictures ?? [],
      );
      return [knot, row] as const;
    });
    await savePictures('docs/ropes3d', new Map(rows));
  }
  console.log(`${results.length} cases in ${((performance.now() - started) / 1000).toFixed(0)} s`);
} else {
  parentPort?.on('message', (job: Case) => parentPort?.postMessage(measure(job)));
}
