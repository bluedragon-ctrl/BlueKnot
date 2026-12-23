import { describe, expect, it } from 'vitest';
import type { Tie } from '../model/tie.ts';
import type { LooseCache } from '../solver/looseRopes.ts';
import { type Calculator, calculateHere } from './calculator.ts';
import { copy, cylinder, tighten } from './handTying.ts';
import { createTying, solveTie } from './tying.ts';

/** Works ropes out later, as the worker does, and counts how often it is asked. */
function beside() {
  const waiting: (() => void)[] = [];
  let asked = 0;
  const calculator: Calculator = {
    ...calculateHere(cylinder),
    solve(tie: Tie, onDone) {
      asked++;
      waiting.push(() => {
        const cache: LooseCache = new Map();
        solveTie(tie, cylinder, cache);
        onDone([...cache]);
      });
      return () => {};
    },
  };
  const answer = () => waiting.shift()?.();
  return { calculator, answer, asked: () => asked };
}

describe('ropes tightened in 3D', () => {
  it('are not worked out again for a thickness seen before', () => {
    const { calculator, answer, asked } = beside();
    const tying = createTying(cylinder, 0.6, () => {}, [], undefined, { in3D: true, calculator });
    tighten(tying, 5000, 5);
    const shown = copy(tying);

    tying.setThickness(1);
    expect(asked()).toBe(1);
    answer();
    tying.setThickness(0.6);
    expect(asked()).toBe(1);
    expect(tying.busy).toBe(false);
    expect(copy(tying)).toEqual(shown);

    tying.setThickness(1);
    expect(asked()).toBe(1);
  });
});
