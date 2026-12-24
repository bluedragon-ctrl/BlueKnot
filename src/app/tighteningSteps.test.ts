import { describe, expect, it } from 'vitest';
import type { SurfacePosition } from '../model/geometry.ts';
import { ROPE_THICKNESS, type Step } from '../model/tie.ts';
import {
  at,
  copy,
  crossings,
  cylinder,
  gap,
  HITCH,
  HOOK,
  loose,
  startTying,
  tighten,
  tyingWith,
  WRAP,
  type wrap,
} from './handTying.ts';
import { solveTie } from './tying.ts';

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  const make = (places: Parameters<typeof wrap>[1]) => tyingWith(thickness, places);

  it('does not jump on release, and replays the same after another thickness', () => {
    for (const places of [WRAP, HITCH]) {
      const tying = make(places);
      const tightening = tying.startTightening('P');
      for (let i = 0; i < 20; i++) tightening.advance(0.2);
      const moving = copy(tying);
      tightening.finish();
      // Blue ropes that were not touched are only known on release, and laid as before then.
      copy(tying).forEach((points, i) => {
        expect(gap(points, moving[i] as Float64Array)).toBeLessThan(0.01);
        expect(gap(moving[i] as Float64Array, points)).toBeLessThan(0.01);
      });
      const shown = tying.scene.lines;
      // Another thickness and back again works everything out from the steps.
      tying.setThickness(thickness === 1 ? 0.6 : 1);
      tying.setThickness(thickness);
      expect(tying.scene.lines).toEqual(shown);
    }
  });

  it('repeats the rounds, whatever the amount says', () => {
    for (const places of [WRAP, HOOK, HITCH]) {
      const tying = make(places);
      tighten(tying, 10);
      const { tie, scene } = tying;
      const steps = tie.steps.map((step) =>
        step.do === 'tighten' ? { ...step, amount: step.amount + 0.1 } : step,
      );
      const { lines } = solveTie({ ...tie, steps }, cylinder, new Map());
      expect(lines).toEqual(scene.lines);
    }
  });

  it('can be continued, keeping the tightened hook', () => {
    const tying = make(HOOK);
    tighten(tying);
    const before = crossings(tying);
    // The end first pulls the blue ropes as far as they still go. Laying rope after that keeps the hook.
    const drag = tying.startDrag({ kind: 'end', rope: 'P' }, 1, false);
    let from = loose(tying).route.path.at(-1) as SurfacePosition;
    let kept: readonly SurfacePosition[] | undefined;
    for (const [u, v] of [
      [0.2, 0.5],
      [0.3, 0.45],
      [0.6, 0.4],
    ] as const) {
      for (let i = 1; i <= 40; i++) {
        const { wrap: state } = drag.moveTo(
          at(from.u + ((u - from.u) * i) / 40, from.v + ((v - from.v) * i) / 40),
        );
        if (!state?.pulling) kept ??= loose(tying).route.path.slice(0, 20);
      }
      from = at(u, v);
    }
    drag.finish();
    expect(kept).toHaveLength(20);
    expect(loose(tying).route.path.slice(0, 20)).toEqual(kept);
    expect(loose(tying).route.path.at(-1)?.u).toBeCloseTo(0.6, 6);
    expect(crossings(tying)).toEqual(before);

    // The same again from the steps alone, after the thickness was changed there and back.
    const { lines } = tying.scene;
    tying.setThickness(thickness === 1 ? 0.6 : 1);
    tying.setThickness(thickness);
    expect(tying.scene.lines).toEqual(lines);
  });

  it('does not change when a blue rope is pulled afterwards', () => {
    const tying = make(WRAP);
    tighten(tying);
    const { route } = loose(tying);
    const pull = tying.startDrag({ kind: 'section', rope: 'L', between: ['k1', 'k2'] }, 0.5, false);
    pull.moveTo(at(-0.03, 0.62));
    pull.finish();
    expect(loose(tying).route).toEqual(route);
  });
});

it('takes nothing out when the rope is tight already', () => {
  const tying = startTying(0.6);
  const before = tying.scene.lines;
  expect(tighten(tying).amount).toBeLessThan(0.05);
  expect(tying.scene.lines.map((l) => l.points.length)).toHaveLength(before.length);
});

it('has a step that survives saving', () => {
  const step: Step = { id: 't', do: 'tighten', rope: 'P', amount: 3.25, rounds: 140, tight: false };
  expect(JSON.parse(JSON.stringify(step))).toEqual(step);
});
