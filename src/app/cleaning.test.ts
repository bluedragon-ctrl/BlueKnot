import { describe, expect, it } from 'vitest';
import type { SurfacePosition } from '../model/geometry.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import type { LooseCache } from '../solver/looseRopes.ts';
import { type Calculator, calculateHere } from './calculator.ts';
import { type CleaningResult, describeCleaning, isTidy, looksOf } from './cleaning.ts';
import {
  AROUND_BLUE,
  asDrawn,
  asTight,
  at,
  CLASSICAL,
  copy,
  cylinder,
  DEEPEST,
  gap,
  HOOK,
  loose,
  OVERHAND,
  type Place,
  replayed,
  ropeUsed,
  startTying,
  strands,
  tighten,
  tyingWith,
  wrap,
  wrapAlong,
} from './handTying.ts';
import { pathOf, pinsOf } from './pinHands.ts';
import { howRopesAreTied, isRed } from './strandIdentity.ts';
import { strandsOnScreen } from './strandLooks.ts';
import { createTying, solveTie, type Tying } from './tying.ts';

const looks = ({ scene }: Tying) => looksOf(scene, cylinder);

function clean(tying: Tying): CleaningResult {
  let result: CleaningResult | undefined;
  tying.cleanUp('P', (done) => {
    result = done;
  });
  if (!result) throw new Error('Cleaning up said nothing');
  return result;
}

/** Strands lie beside each other afterwards, and the steps alone give the same ropes. */
function expectClean(tying: Tying, name = '') {
  const { deep, bend } = looks(tying);
  expect(deep, name).toBeLessThan(DEEPEST);
  // Rope bent more sharply than 0.5 would cut into itself.
  expect(bend, name).toBeGreaterThan(0.6);
  expect(replayed(tying), name).toEqual(copy(tying));
}

/** Moves the place at a share of the path, stopping at other ropes. */
function move(tying: Tying, share: number, du: number, dv: number) {
  const { path } = loose(tying).route;
  const place = Math.round(path.length * share);
  const from = path[place - 1] as SurfacePosition;
  const drag = tying.startDrag({ kind: 'part', rope: 'P', place }, 0, false);
  for (let i = 1; i <= 12; i++) {
    drag.moveTo(at(from.u + (du * i) / 12, from.v + (dv * i) / 12), false, true);
  }
  drag.finish();
}

/** Moves the place at a share of the path into the middle of the rope, where its knot is. */
function moveIntoKnot(tying: Tying, share: number) {
  const { path } = loose(tying).route;
  const middle = path[Math.round(path.length / 2)] as SurfacePosition;
  const from = path[Math.round(path.length * share) - 1] as SurfacePosition;
  move(tying, share, middle.u - from.u - Math.round(middle.u - from.u), middle.v - from.v);
}

/**
 * Ties a tight knot and moves rope into it, so that strands are inside each other or bends too sharp.
 * Whether one move does that depends on how the knot turned out, so it moves on until one does.
 */
function tieMessyKnot(tying: Tying) {
  wrap(tying, OVERHAND);
  tighten(tying, 5000, 5);
  for (const share of [0.44, 0.47, 0.38, 0.5, 0.41]) {
    moveIntoKnot(tying, share);
    if (!isTidy(looks(tying))) return;
  }
  throw new Error('No move made the knot messy');
}

const lineOf = (tying: Tying) =>
  strandsOnScreen(tying.scene, cylinder)
    .filter(isRed)
    .map((s) => s.points);

describe.each(Object.values(ROPE_THICKNESS))('rope %s cm thick', (thickness) => {
  // Drawn close together, their strands are up to completely inside each other.
  it.each(['clove hitch', 'cow hitch', 'munter hitch'])('cleans up a %s as drawn', (name) => {
    const tying = startTying(thickness);
    wrapAlong(tying, (CLASSICAL[name] as (typeof CLASSICAL)[string]).line);
    expect(looks(tying).deep).toBeGreaterThan(0.15);
    const drawn = asDrawn(tying);
    expect(clean(tying).kind).toBe('cleaned');
    expect(asTight(tying)).toEqual(drawn);
    expectClean(tying);
  });

  it('leaves tight knots as they are', () => {
    for (const name of ['overhand knot', 'cow hitch']) {
      const tying = startTying(thickness);
      wrapAlong(tying, (CLASSICAL[name] as (typeof CLASSICAL)[string]).line);
      tighten(tying, 5000, 5);
      const before = copy(tying);
      const { steps } = tying.tie;
      expect(clean(tying), name).toEqual({ kind: 'tidy' });
      expect(copy(tying)).toEqual(before);
      expect(tying.tie.steps).toEqual(steps);
    }
  });

  // One case each, as thin rope takes long.
  it.each([0.44, 0.56, 0.62])('cleans up rope moved into its own tight knot at %s', (share) => {
    const tying = tyingWith(thickness, OVERHAND);
    tighten(tying, 5000, 5);
    moveIntoKnot(tying, share);
    const isMessy = !isTidy(looks(tying));
    const before = howRopesAreTied(tying.scene, cylinder);
    const drawn = asDrawn(tying);
    expect(clean(tying).kind).toBe(isMessy ? 'cleaned' : 'tidy');
    if (isMessy) expect([before, drawn]).toContainEqual(asTight(tying));
    expectClean(tying);
  });

  it('cleans up a tight knot that was made messy', () => {
    const tying = startTying(thickness);
    tieMessyKnot(tying);
    const before = howRopesAreTied(tying.scene, cylinder);
    const drawn = asDrawn(tying);
    expect(clean(tying).kind).toBe('cleaned');
    expect([before, drawn]).toContainEqual(asTight(tying));
    expectClean(tying);
  });

  it('cleans up a loop around the blue ropes that was moved', () => {
    for (const [du, dv] of [
      [0, 0.08],
      [-0.1, 0],
    ] as const) {
      const tying = tyingWith(thickness, AROUND_BLUE);
      move(tying, 0.5, du, dv);
      const drawn = asDrawn(tying);
      expect(['cleaned', 'tidy']).toContain(clean(tying).kind);
      expect(asDrawn(tying).own).toEqual(drawn.own);
      expectClean(tying, `moved by ${du}, ${dv}`);
    }
  });

  it.each([
    [-0.05, 0.15],
    [0.05, 0.15],
    [-0.15, 0.12],
  ])(
    'leaves no strands inside each other where the end was laid back to its hook, by %s, %s',
    (u, v) => {
      const tying = tyingWith(thickness, [...HOOK.slice(0, 5), [0.06, 0.45]]);
      tighten(tying, 10, 1);
      const end = pathOf(tying).at(-1) as SurfacePosition;
      const start: Place = [end.u, end.v];
      wrap(tying, [start, [end.u + 0.1, end.v], [end.u + u, end.v + v]]);
      const before = copy(tying);
      const result = clean(tying);
      // A known weak point: blue ropes can roll over each other. Then nothing may change.
      if (result.kind === 'refused') expect(copy(tying)).toEqual(before);
      else expectClean(tying);
    },
  );

  it('takes no slack out, and can be tightened and cleaned up again', () => {
    const tying = tyingWith(thickness, OVERHAND);
    const [used, drawn] = [ropeUsed(tying), asDrawn(tying)];
    clean(tying);
    // Rounder corners are a little shorter.
    expect(ropeUsed(tying)).toBeGreaterThan(used * 0.94);
    tighten(tying, 5000, 5);
    expect(ropeUsed(tying)).toBeLessThan(used * 0.9);
    expect(asTight(tying)).toEqual(drawn);
    expect(clean(tying)).toEqual({ kind: 'tidy' });
    expectClean(tying);
  });

  it('leaves pinned rope and locked knots where they are', () => {
    const tying = startTying(thickness);
    wrapAlong(tying, (CLASSICAL['clove hitch'] as (typeof CLASSICAL)[string]).line);
    const place = Math.round(pathOf(tying).length * 0.5);
    tying.togglePin('P', place);
    const pinned = () => pathOf(tying)[(pinsOf(tying)[0]?.from as number) - 1] as SurfacePosition;
    const before = pinned();
    clean(tying);
    expect(pinsOf(tying)).toHaveLength(1);
    expect(Math.abs(pinned().v - before.v)).toBeLessThan(1e-6);

    const locked = startTying(thickness);
    wrapAlong(locked, (CLASSICAL['cow hitch'] as (typeof CLASSICAL)[string]).line);
    for (const knot of locked.knots('P')) locked.toggleLock('P', knot);
    const stretches = () =>
      pinsOf(locked).map(({ from, to }) => [pathOf(locked)[from - 1], pathOf(locked)[to - 1]]);
    const held = stretches();
    clean(locked);
    const now = stretches();
    expect(now).toHaveLength(held.length);
    now.flat().forEach((p, i) => {
      expect(Math.abs((p?.v ?? 0) - (held.flat()[i]?.v ?? 0))).toBeLessThan(1e-6);
    });
    expect(replayed(locked)).toEqual(copy(locked));
  });
});

it('hardly moves a tight knot', () => {
  const tying = tyingWith(1, OVERHAND);
  tighten(tying, 5000, 5);
  // The button would leave it alone, so this is only the step.
  const [before] = lineOf(tying) as [Float64Array];
  const again = createTying(
    cylinder,
    1,
    () => {},
    [
      ...tying.tie.steps.filter((s) => s.do !== 'place' && s.do !== 'knot'),
      { id: 'clean', do: 'cleanUp', rope: 'P' },
    ],
    strands,
  );
  const [after] = lineOf(again) as [Float64Array];
  expect(gap(after, before)).toBeLessThan(0.2);
});

it('works beside the drawing, from the results that are there, and says what it did after that', () => {
  const waiting: (() => void)[] = [];
  let known = 0;
  const solve: Calculator['solve'] = (tie, results, onDone) => {
    known = results.length;
    waiting.push(() => {
      const cache: LooseCache = new Map(results);
      solveTie(tie, cylinder, cache);
      onDone([...cache]);
    });
    return () => {};
  };
  const said: string[] = [];
  const tying = createTying(cylinder, 1, () => {}, [], strands, {
    calculator: { ...calculateHere(cylinder), solve },
    onWork: (isWorking) => said.push(isWorking ? 'working' : 'done'),
  });
  tieMessyKnot(tying);
  tying.cleanUp('P', (result) => said.push(describeCleaning(result)));
  expect(tying.busy).toBe(true);
  // The tightening before it is not worked out again.
  expect(known).toBeGreaterThan(0);
  for (let answer = waiting.shift(); answer; answer = waiting.shift()) answer();
  expect(tying.busy).toBe(false);
  // Some knots need a second attempt.
  const attempt = ['working', 'done'];
  expect([attempt, [...attempt, ...attempt]]).toContainEqual(said.slice(0, -1));
  expect(said.at(-1)).toContain('Cleaned up');
});

it('says in plain words what it did', () => {
  const [bad, good] = [
    { deep: 0.6, bend: 0.3 },
    { deep: 0.02, bend: 0.9 },
  ];
  expect(describeCleaning({ kind: 'cleaned', before: bad, after: good })).toBe(
    'Cleaned up: moved strands apart and rounded sharp bends',
  );
  expect(describeCleaning({ kind: 'tidy' })).toBe('Nothing needed cleaning up');
});
