/**
 * Replays a problem report from the app and says where the ropes go wrong.
 *
 *   npm run report             the newest report in the Downloads folder
 *   npm run report -- <file>   a certain report
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import packageJson from '../package.json' with { type: 'json' };
import { parseReport, replayDrag, replayReport } from '../src/app/report.ts';
import type { SurfacePosition } from '../src/model/geometry.ts';
import type { Crossing, Step } from '../src/model/tie.ts';
import { createCylinder } from '../src/shapes/cylinder.ts';
import type { Findings } from '../src/solver/inspect.ts';

/** Shown for each step. The rest is only counted. */
const MOST_SHOWN = 5;

function newestReport(): string {
  const folder = join(homedir(), 'Downloads');
  const files = readdirSync(folder)
    .filter((name) => name.startsWith('blueknot-report-') && name.endsWith('.json.gz'))
    .map((name) => join(folder, name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (!files[0]) throw new Error(`No report found in ${folder}`);
  return files[0];
}

const place = ({ u, v }: SurfacePosition) => `u ${u.toFixed(3)}, v ${v.toFixed(3)}`;

function describeStep(step: Step | undefined): string {
  if (!step) return 'start';
  if (step.do === 'tighten') return `tighten by ${step.amount.toFixed(1)} cm`;
  if (step.do === 'cleanUp') return 'clean up';
  if (step.do === 'pullEnd')
    return `pull the end to ${place(step.hand.at(-1)?.to as SurfacePosition)}`;
  if (step.do === 'pin') return `pin from ${step.from.toFixed(1)} to ${step.to.toFixed(1)} cm`;
  if (step.do === 'unpin') return `remove the pin at ${step.at.toFixed(1)} cm`;
  if (step.do === 'lock') return `lock a knot with ${step.stretches.length} stretches of rope`;
  if (step.do === 'unlock') return `unlock the knot locked in ${step.lock}`;
  if (step.do === 'move') return `move to ${place(step.to)}`;
  if (step.do === 'pull') {
    return `pull ${step.rope} to ${place(step.to)}${step.mirror ? ', mirrored' : ''}`;
  }
  if (step.do === 'wrap') return `wrap, ${step.path.length} places`;
  return step.do;
}

/** The order along the rope, for example "L over, P under". */
const describeCrossings = (crossings: readonly Crossing[]) =>
  [...crossings]
    .sort((a, b) => a.at - b.at)
    .map((c) => `${c.rope} ${c.under ? 'under' : 'over'}`)
    .join(', ') || 'none';

function describeFindings({ overlaps, wrongOrder }: Findings): string[] {
  const hidden = overlaps.length - MOST_SHOWN;
  return [
    ...wrongOrder.map(
      ({ rope, other, under, at }) =>
        `WRONG ORDER: ${rope} should be ${under ? 'under' : 'over'} ${other} at ${place(at)}`,
    ),
    ...overlaps
      .slice(0, MOST_SHOWN)
      .map(
        ({ between, depth, at }) =>
          `overlap ${between.join(' and ')}: ${Math.round(depth * 100)}% of a strand at ${place(at)}`,
      ),
    ...(hidden > 0 ? [`and ${hidden} smaller overlaps`] : []),
  ];
}

const file = process.argv[2] ?? newestReport();
const report = parseReport(gunzipSync(readFileSync(file)).toString('utf8'));
const { app, note, spot, eye, tie, lastDrag, picture } = report;
const part = createCylinder(tie.shape.radius, tie.shape.height);

console.log(`Report: ${file}`);
console.log(
  `Made with ${app.version} (${app.build}, ${app.backend}), this is ${packageJson.version}`,
);
console.log(
  `Ropes: ${tie.ropes.map((r) => `${r.id} ${r.thickness * 10} mm ${r.strands === 1 ? 'single' : 'doubled'}`).join(', ')}`,
);
console.log(`Note: ${note || 'none'}`);
if (spot) console.log(`Marked: ${place(spot.at)}, ${spot.rope ? `rope ${spot.rope}` : 'no rope'}`);
console.log(`Seen from: ${place(part.toSurface(eye))}`);

const image = /^data:image\/jpeg;base64,(.+)$/.exec(picture)?.[1];
if (image) {
  mkdirSync('reports', { recursive: true });
  const path = join('reports', `${basename(file, '.json.gz')}.jpg`);
  writeFileSync(path, Buffer.from(image, 'base64'));
  console.log(`Picture: ${path}`);
}

// Steps from the older way of tightening, which went in 0.14.0, do not say for how many rounds.
if (tie.steps.some((step) => step.do === 'tighten' && step.rounds === undefined)) {
  console.log(
    '\nTIGHTENED IN THE OLDER WAY, which is gone. The replay tightens in 3D, so it will differ.',
  );
}

const { stages, difference, sameCrossings } = replayReport(report, part);
const matches = difference < 1e-6 && sameCrossings;
console.log(
  matches
    ? '\nThe replay matches what the user saw.'
    : `\nTHE REPLAY DIFFERS: ropes up to ${difference.toFixed(3)} cm away, crossings ${sameCrossings ? 'the same' : 'different'}. Use the version that made the report, or look for a difference between the live and the replayed result.`,
);
let before = '';
stages.forEach((stage, i) => {
  console.log(`\n${i}. ${describeStep(stage.step)}`);
  const crossings = describeCrossings(stage.crossings);
  if (crossings !== before) console.log(`   crossings: ${crossings}`);
  before = crossings;
  for (const text of describeFindings(stage)) console.log(`   ${text}`);
});

if (lastDrag) {
  const { grip, moves, kept } = lastDrag;
  console.log(
    `\nLast drag: ${grip.kind} of ${grip.rope}, ${moves.length} moves, ${kept ? 'kept' : 'cancelled'}`,
  );
  const moments = replayDrag(lastDrag, part);
  const deepest = (f: Findings) => f.overlaps[0]?.depth ?? 0;
  const worst = moments.reduce((a, b) => (deepest(b) > deepest(a) ? b : a), moments[0] as Findings);
  const wrong = moments.find((moment) => moment.wrongOrder.length > 0);
  for (const [name, moment] of [
    ['Deepest overlaps', worst],
    ['First wrong order', wrong],
  ] as const) {
    if (!moment) continue;
    const number = 'move' in moment ? moment.move : 0;
    console.log(`   ${name}, at move ${number}:`);
    for (const text of describeFindings(moment)) console.log(`      ${text}`);
  }
}
