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

describe('pulls', () => {
  const to = { part: 'body', u: 0.9, v: 0.6 };
  const pull: Step = { id: 'x', do: 'pull', rope: 'L', between: ['k1', 'k2'], at: 0.4, to };
  const pullsOf = (...steps: Step[]) =>
    buildNetwork(withSteps(...startingTie.steps, ...steps)).pulls;

  it('keeps the last pull on a section', () => {
    const again = { ...pull, id: 'y', at: 0.5 };
    expect(pullsOf(pull, again).map((p) => p.at)).toEqual([0.5]);
  });

  it('mirrors to the opposite rope', () => {
    const [own, other] = pullsOf({ ...pull, mirror: true });
    expect(own).toMatchObject({ rope: 'L', to });
    expect(other).toMatchObject({ rope: 'R', between: ['k1', 'k2'], at: 0.4 });
    expect(other?.to.u).toBeCloseTo(0.1, 10);
    expect(other?.to.v).toBe(0.6);
  });
});

it('replaces the path of a loose end with each wrap', () => {
  const places = [0.2, 0.3, 0.4].map((u) => ({ part: 'body', u, v: 0.7 }));
  const { nodes, sections } = buildNetwork(
    withSteps(
      ...startingTie.steps,
      { id: 'x', do: 'wrap', rope: 'P', path: places.slice(0, 1) },
      { id: 'y', do: 'wrap', rope: 'P', path: places },
    ),
  );
  const last = sections.at(-1);
  expect(last?.route).toEqual(places.slice(0, 2));
  expect(nodes.get(last?.to ?? '')).toMatchObject({ kind: 'end', at: places[2] });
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
    ['wrap without a loose end', [placeL, { id: 'x', do: 'wrap', rope: 'L', path: [at] }], 'loose'],
    [
      'pull on a missing section',
      [placeL, { id: 'x', do: 'pull', rope: 'L', between: ['k1', 'k2'], at: 0.5, to: at }],
      'no section',
    ],
  ])('%s', (_, steps, message) => {
    const build = () => buildNetwork(withSteps(...steps));
    expect(build).toThrow(StepError);
    expect(build).toThrow(/^Step x: /);
    expect(build).toThrow(message);
  });
});

describe('tightening', () => {
  const to = { part: 'body', u: 0.3, v: 0.6 };
  const wrap: Step = { id: 'w', do: 'wrap', rope: 'P', path: [at, to] };
  const tighten: Step = { id: 't', do: 'tighten', rope: 'P', amount: 5 };
  const onwards: Step = { id: 'o', do: 'wrap', rope: 'P', path: [at], after: 12 };
  const looseOf = (...steps: Step[]) =>
    buildNetwork(withSteps(...startingTie.steps, ...steps)).sections.find((s) => s.route);

  it('keeps the changes in order, and where the end was before them', () => {
    const loose = looseOf(wrap, tighten, onwards);
    expect(loose?.changes?.map((change) => change.kind)).toEqual(['tighten', 'continue']);
    expect(loose?.laidEnd).toEqual(to);
  });

  it('starts again with a complete new path', () => {
    expect(looseOf(tighten, wrap)?.changes).toEqual([]);
  });

  it('remembers the pulls made before it', () => {
    const pull: Step = { id: 'x', do: 'pull', rope: 'L', between: ['k1', 'k2'], at: 0.4, to };
    const [first, second] = looseOf(tighten, pull, tighten)?.changes ?? [];
    expect(first).toMatchObject({ pulls: [] });
    expect(second).toMatchObject({ pulls: [{ rope: 'L' }] });
  });

  it('needs a loose end and an amount', () => {
    expect(() => looseOf({ ...tighten, rope: 'L' })).toThrow(StepError);
    expect(() => looseOf({ ...tighten, amount: -1 })).toThrow(StepError);
  });
});
