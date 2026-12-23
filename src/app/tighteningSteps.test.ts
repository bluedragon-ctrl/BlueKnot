import { describe, expect, it } from 'vitest';
import { ROPE_THICKNESS, type Step } from '../model/tie.ts';
import {
  at,
  crossings,
  cylinder,
  HITCH,
  HOOK,
  loose,
  tighten,
  tyingWith,
  WRAP,
  wrap,
} from './handTying.ts';
import { createTying, solveTie } from './tying.ts';

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  const make = (places: Parameters<typeof wrap>[1]) => tyingWith(thickness, places);

  it('does not depend on how the work is divided, and does not jump on release', () => {
    for (const places of [WRAP, HITCH]) {
      const [slow, fast] = [make(places), make(places)];
      const tightening = slow.startTightening('P');
      for (let i = 0; i < 20; i++) tightening.advance(0.2);
      const shown = slow.scene.lines;
      const { amount } = tightening.advance(0);
      tightening.finish();
      expect(slow.scene.lines).toEqual(shown);
      // Another thickness and back again works everything out from the steps.
      slow.setThickness(thickness === 1 ? 0.6 : 1);
      slow.setThickness(thickness);
      expect(slow.scene.lines).toEqual(shown);

      const other = fast.startTightening('P');
      let done = 0;
      while (done < amount) done = other.advance(amount - done).amount;
      other.finish();
      expect(fast.scene.lines).toEqual(shown);
    }
  });

  it('gives the same when another browser rounds the last digits differently', () => {
    for (const places of [WRAP, HOOK, HITCH]) {
      const tying = make(places);
      tighten(tying, 10);
      const { tie, scene } = tying;
      const steps = tie.steps.map((step) =>
        step.do === 'tighten' ? { ...step, amount: step.amount + 1e-13 } : step,
      );
      const { lines } = solveTie({ ...tie, steps }, cylinder, new Map());
      expect(lines).toEqual(scene.lines);
    }
  });

  it('can be continued, keeping the tightened hook', () => {
    const tying = make(HOOK);
    tighten(tying);
    const kept = loose(tying).route.path.slice(0, 20);
    const before = crossings(tying);
    wrap(tying, [
      [0.2, 0.5],
      [0.3, 0.45],
      [0.6, 0.4],
    ]);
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

it('stores nothing when the rope is tight already', () => {
  const tying = createTying(cylinder, 0.6, () => {});
  const before = tying.scene.lines;
  expect(tighten(tying).amount).toBeLessThan(0.05);
  expect(tying.scene.lines.map((l) => l.points.length)).toHaveLength(before.length);
});

it('has a step that survives saving', () => {
  const step: Step = { id: 't', do: 'tighten', rope: 'P', amount: 3.25 };
  expect(JSON.parse(JSON.stringify(step))).toEqual(step);
});
