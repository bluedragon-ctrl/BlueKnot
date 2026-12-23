import { describe, expect, it } from 'vitest';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { inspectRopes } from '../solver/inspect.ts';
import { distanceBetween } from '../solver/route.ts';
import {
  at,
  copy,
  cylinder,
  HOOK,
  loose,
  OVERHAND,
  type Place,
  reach,
  ropeUsed,
  START,
  spare,
  strands,
  tighten,
  wrap,
} from './handTying.ts';
import { howRopesAreTied, isRed } from './strandIdentity.ts';
import { deepest, strandsOnScreen } from './strandLooks.ts';
import { createTying, type DragState, type Tying } from './tying.ts';

/** Strands may be this deep inside each other once tight, in parts of their thickness. */
const DEEPEST = 0.1;

function make(thickness: number, places: readonly Place[]): Tying {
  const tying = createTying(cylinder, thickness, () => {}, [], strands, { in3D: true });
  wrap(tying, places);
  return tying;
}

/** Moves the rope at the place nearest to the first point through the others. */
function move(tying: Tying, ...points: readonly Place[]) {
  const [[u, v]] = points as [Place];
  const { path } = loose(tying).route;
  const away = path.map((p) => distanceBetween(cylinder, p, at(u, v)));
  const place = away.indexOf(Math.min(...away)) + 1;
  const drag = tying.startDrag({ kind: 'part', rope: 'P', place }, 0, false);
  let from = [u, v];
  let state: DragState | undefined;
  for (const [toU, toV, under = false] of points.slice(1)) {
    for (let i = 1; i <= 12; i++) {
      const [a, b] = from as [number, number];
      state = drag.moveTo(at(a + ((toU - a) * i) / 12, b + ((toV - b) * i) / 12), under);
    }
    from = [toU, toV];
  }
  drag.finish();
  return state;
}

const overlap = (tying: Tying) => deepest(strandsOnScreen(tying.scene, cylinder));
const own = (tying: Tying) => howRopesAreTied(tying.scene, cylinder).own;
/** Furthest the red rope reaches to the right, in turns. */
const furthest = (tying: Tying) =>
  Math.max(...loose(tying).route.path.map(({ u }) => (u > 0.8 ? u - 1 : u)));

/** The steps alone give the same ropes, also after a detour. */
function expectReplay(tying: Tying, thickness: number) {
  const shown = copy(tying);
  tying.setThickness(thickness === 1 ? 0.6 : 1);
  tying.setThickness(thickness);
  expect(copy(tying)).toEqual(shown);
}

/** Thin rope takes many rounds. */
const TIMEOUT = 150_000;

describe.each(Object.entries(ROPE_THICKNESS))(
  'in 3D at %s rope thickness',
  {
    timeout: TIMEOUT,
  },
  (_, thickness) => {
    it('opens the blue ropes it is hooked on, and closes them when it is taken away', () => {
      const tying = make(thickness, HOOK);
      const before = reach(tying, 'L');
      tighten(tying, 5000, 5);
      expect(reach(tying, 'L')).toBeGreaterThan(before + 0.3);
      expect(overlap(tying)).toBeLessThan(DEEPEST);
      // Rope lengths are not strict, but blue rope must not get much longer either.
      expect(spare(tying, 'L')).toBeGreaterThan(-1);
      expectReplay(tying, thickness);
      // The hand follows the rope back.
      const back = loose(tying).route.path.map(({ u, v }): Place => [u > 0.5 ? u - 1 : u, v]);
      wrap(tying, [...back.reverse().filter((_, i) => i % 3 === 0), START]);
      expect(reach(tying, 'L')).toBeCloseTo(before, 5);
    });

    it('goes on after more rope was laid, and stays as it was before that', () => {
      const tying = make(thickness, OVERHAND);
      tighten(tying, 5000, 5);
      const { path } = loose(tying).route;
      const { space } = loose(tying);
      wrap(tying, [
        [0.5, 0.4],
        [0.6, 0.3],
        [0.8, 0.3],
      ]);
      const now = loose(tying);
      const kept = Math.floor(path.length * 0.8);
      expect(now.route.path.slice(0, kept)).toEqual(path.slice(0, kept));
      expect(now.space?.slice(0, kept)).toEqual(space?.slice(0, kept));
      expect(own(tying)).toEqual([3]);
      tighten(tying, 5000, 5);
      expect(own(tying)).toEqual([3]);
      expect(overlap(tying)).toBeLessThan(DEEPEST);
      expectReplay(tying, thickness);
    });

    it('goes on after a part was moved', () => {
      const tying = make(thickness, [START, [0.2, 0.3], [0.5, 0.3]]);
      tighten(tying, 5000, 5);
      const used = ropeUsed(tying);
      move(tying, [0.2, 0.55], [0.35, 0.6]);
      expect(ropeUsed(tying)).toBeGreaterThan(used + 1);
      tighten(tying, 5000, 5);
      expect(ropeUsed(tying)).toBeLessThan(used + 1);
      expectReplay(tying, thickness);
    });

    it('keeps the loop of a slipped knot, however often it is tightened', () => {
      const tying = make(thickness, [...OVERHAND.slice(0, 6), [0.05, 0.4], [-0.1, 0.32]]);
      move(tying, [0.07, 0.52], [0.27, 0.53, true], [0.52, 0.56]);
      const before = furthest(tying);
      tighten(tying, 5000, 5);
      expect(furthest(tying)).toBeGreaterThan(before - 0.12);
      tighten(tying, 5000, 5);
      expect(furthest(tying)).toBeGreaterThan(before - 0.12);
      // The held loop keeps its bends as drawn, which can be pinched, so only other rope counts.
      const { overlaps } = inspectRopes(tying.scene.network, tying.scene.lines, cylinder);
      expect(Math.max(0, ...overlaps.map((o) => o.depth))).toBeLessThan(DEEPEST);
    });

    it('leaves pinned rope where it is', () => {
      const tying = make(thickness, [START, [0.35, 0.6], [0.1, 0.4]]);
      const { path } = loose(tying).route;
      const place = path.findIndex((p) => p.u === Math.max(...path.map((q) => q.u))) + 1;
      const pinned = path[place - 1] as (typeof path)[number];
      tying.togglePin('P', place);
      tighten(tying, 5000, 5);
      const near = () =>
        Math.min(...loose(tying).route.path.map((p) => distanceBetween(cylinder, p, pinned)));
      expect(near()).toBeLessThan(0.05);
      expect(loose(tying).pins).toHaveLength(1);
      expectReplay(tying, thickness);
    });

    it('leaves blue rope that was pulled by hand where it is held', () => {
      const tying = make(thickness, []);
      const between = ['k1', 'k2'] as const;
      const pull = tying.startDrag({ kind: 'section', rope: 'R', between }, 0.5, false);
      pull.moveTo(at(0.05, 0.63));
      pull.finish();
      const held = reach(tying, 'R');
      wrap(tying, [START, [0.2, 0.68], [-0.12, 0.68], [-0.12, 0.57, true], [0.2, 0.57, true]]);
      tighten(tying, 5000, 5);
      expect(Math.abs(reach(tying, 'R') - held)).toBeLessThan(0.6 + thickness);
      expect(overlap(tying)).toBeLessThan(DEEPEST);
    });
  },
);

it('gives the same ropes however the work is divided, and switches between both ways', () => {
  const [one, other] = [make(1, OVERHAND), make(1, OVERHAND)];
  tighten(one, 5000, 5);
  tighten(other, 5000, 0.7);
  expect(copy(one)).toEqual(copy(other));

  const shown = copy(one);
  one.setIn3D(false);
  expect(copy(one)).not.toEqual(shown);
  expect(one.tie.in3D).toBe(false);
  one.setIn3D(true);
  expect(copy(one)).toEqual(shown);
  expect(strandsOnScreen(one.scene, cylinder).filter(isRed)).toHaveLength(strands.loose);
});

it('takes out about as much as asked for, and the same again from the step', () => {
  const tying = make(1, OVERHAND);
  const pull = tying.startTightening('P');
  let state = pull.advance(0);
  while (!state.ready || state.amount < 4) state = pull.advance(0.5);
  pull.finish();
  expect(state.tight).toBe(false);
  expect(state.amount).toBeLessThan(6);
  expectReplay(tying, 1);
});
