/**
 * Tests locked knots with a slipped overhand knot, in `docs/ropes3d/locked-loop.jpg`.
 *
 *   npm run ropes3d:locked
 *
 * Rope has no friction in 3D, so the loop slides out. Holding the loop while the knot
 * closes, and locking the knot then, keeps it.
 */
import { CLASSICAL, cylinder, wrap } from '../../src/app/knotRoutes.ts';
import { createTying, type Tying } from '../../src/app/tying.ts';
import { STRAND_CHOICES } from '../../src/model/startingTie.ts';
import { looseRope } from '../../src/solver/looseRopes.ts';
import { Ropes, type StrandInput } from '../../src/solver/ropes3d.ts';
import { distanceBetween } from '../../src/solver/route.ts';
import { type Picture, savePictures } from '../knotPictures.ts';
import { deepest, liftScene, sceneOf, strandsNow } from './lift.ts';

const at = (u: number, v: number) => ({ part: 'body', u, v });

/** An overhand knot, but with a loop of the last part pulled through instead of the end. */
function slipped(thickness: number, strands: string): Tying {
  const tying = createTying(cylinder, thickness, () => {}, [], STRAND_CHOICES[strands]);
  const { line } = CLASSICAL['overhand knot'] as (typeof CLASSICAL)[string];
  wrap(tying, [...line.slice(0, 6), [0.05, 0.4], [-0.1, 0.32]]);
  const { path } = looseRope(tying.scene.network, 'P').route;
  const away = path.map((place) => distanceBetween(cylinder, place, at(0.07, 0.52)));
  const place = away.indexOf(Math.min(...away)) + 1;
  const drag = tying.startDrag({ kind: 'part', rope: 'P', place }, 0, false);
  // Further than the first loop, which reaches 0.4 turns.
  let from: readonly [number, number] = [0.07, 0.52];
  for (const [u, v, under] of [[0.27, 0.53, true] as const, [0.45, 0.56, false] as const]) {
    for (let i = 1; i <= 12; i++) {
      const t = i / 12;
      drag.moveTo(at(from[0] + (u - from[0]) * t, from[1] + (v - from[1]) * t), under, false);
    }
    from = [u, v];
  }
  drag.finish();
  return tying;
}

/** The furthest point to the right of each red strand, and how far that is, in turns. */
function tips(ropes: Ropes) {
  return ropes.strands.flatMap(({ fixed }, strand) => {
    if (fixed) return [];
    const points = ropes.points(strand);
    let best = { strand, turn: -1, place: [0, 0, 0] as [number, number, number] };
    for (let k = 0; k < points.length; k += 3) {
      const [x, y, z] = [points[k], points[k + 1], points[k + 2]] as [number, number, number];
      const angle = Math.atan2(x, z) / (2 * Math.PI);
      const turn = angle < -0.25 ? angle + 1 : angle;
      if (turn > best.turn) best = { strand, turn, place: [x, y, z] };
    }
    return [best];
  });
}

const reach = (ropes: Ropes) => Math.max(...tips(ropes).map(({ turn }) => turn)).toFixed(2);
const run = (ropes: Ropes, rounds: number, most = 0.4) => {
  for (let i = 0; i < rounds; i++) ropes.round(most);
};

const stiff = (strands: readonly StrandInput[]) =>
  strands.map((strand): StrandInput => {
    const { limit, ...rest } = strand;
    return limit === undefined ? strand : { ...rest, fixed: true };
  });

const row: Picture[] = [];
for (const [strands, thickness] of [
  ['single', 1],
  ['doubled', 0.4],
  ['doubled', 1],
  ['doubled', 1.6],
] as const) {
  const tying = slipped(thickness, strands);
  const what = `${strands} ${thickness * 10} mm`;
  const show = (label: string, ropes: Ropes) => {
    if (thickness !== 1) return;
    const scene = sceneOf(strandsNow(ropes), tying.scene);
    row.push({ label: `${label}, ${what}`, scene, around: cylinder.toPoint(at(0.3, 0.53)) });
  };
  const results = [false, true].map((isLocked) => {
    // Blue ropes stay here, and the loop is held by hand.
    const ropes = new Ropes(stiff(liftScene(tying.scene, cylinder)), cylinder);
    // The rope grows to its full thickness first, so that both strands have room where they are held.
    run(ropes, 110, 0.05);
    for (const { strand, place } of tips(ropes)) ropes.hold(strand, place);
    run(ropes, 900);
    const before = reach(ropes);
    if (!isLocked) show('held', ropes);
    ropes.release();
    if (isLocked) ropes.lock();
    run(ropes, 900);
    show(isLocked ? 'locked' : 'let go', ropes);
    const overlap = `${(deepest(strandsNow(ropes)) * 100).toFixed(1)}%`;
    return `${isLocked ? 'locked' : 'not locked'}: loop reaches ${before} -> ${reach(ropes)} turns, overlap ${overlap}`;
  });
  console.log([what.padEnd(14), ...results].join('  '));
}
await savePictures('docs/ropes3d', new Map([['locked loop', row]]));
