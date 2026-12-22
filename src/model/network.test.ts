import { describe, expect, it } from 'vitest';
import { buildNetwork, StepError } from './network.ts';
import { startingTie } from './startingTie.ts';
import type { Step, Tie } from './tie.ts';

const withSteps = (...steps: Step[]): Tie => ({ ...startingTie, steps });
const [placeL, placeR, knot1] = startingTie.steps as [Step, Step, Step];
const at = { part: 'body', u: 0, v: 0.5 };

it('splits each rope into sections at the knots, in order', () => {
  const { sections, nodes } = buildNetwork(startingTie);
  const along = (rope: string) =>
    sections.filter((s) => s.rope === rope).map((s) => [s.from, s.to, s.slack]);
  expect(along('L')).toEqual([
    ['s1.0', 'k1', 0],
    ['k1', 'k2', 4],
    ['k2', 'k3', 4],
    ['k3', 's1.1', 0],
  ]);
  expect(along('R').map(([from]) => from)).toEqual(['s2.0', 'k1', 'k2', 'k3']);
  expect(nodes.get('k1')?.ropes).toEqual(['L', 'R']);
});

it('survives saving and loading as JSON', () => {
  expect(buildNetwork(JSON.parse(JSON.stringify(startingTie)))).toEqual(buildNetwork(startingTie));
});

describe('refuses impossible steps and names the step', () => {
  it.each<[string, Step[], string]>([
    ['unknown rope', [{ id: 'x', do: 'place', rope: 'Z', path: [at, at] }], 'unknown rope "Z"'],
    ['rope placed twice', [placeL, { ...placeL, id: 'x' }], 'already placed'],
    ['path too short', [{ id: 'x', do: 'place', rope: 'L', path: [at] }], 'two points'],
    ['knot on a loose rope', [placeL, { ...knot1, id: 'x' }], '"R" is not placed'],
    [
      'knot on one rope',
      [placeL, { id: 'x', do: 'knot', node: 'k', ropes: ['L', 'L'], at }],
      'different ropes',
    ],
    ['node name used twice', [placeL, placeR, knot1, { ...knot1, id: 'x' }], '"k1" already exists'],
    [
      'negative slack',
      [placeL, placeR, { id: 'x', do: 'knot', node: 'k', ropes: ['L', 'R'], at, slack: -1 }],
      'negative',
    ],
  ])('%s', (_, steps, message) => {
    const build = () => buildNetwork(withSteps(...steps));
    expect(build).toThrow(StepError);
    expect(build).toThrow(/^Step x: /);
    expect(build).toThrow(message);
  });
});
