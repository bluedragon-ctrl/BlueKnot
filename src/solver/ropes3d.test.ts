import { describe, expect, it } from 'vitest';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { createCylinder } from '../shapes/cylinder.ts';
import { lengthOf, nearest, Ropes, resample, type StrandInput } from './ropes3d.ts';
import { createPull3D } from './tighten3d.ts';

const cylinder = createCylinder(15, 80);

/** Two loops that hold each other, like links of a chain, pulled apart by their ends. */
function links(thickness: number, extra: Partial<StrandInput> = {}): StrandInput[] {
  const loop = (way: 1 | -1, name: string) => ({
    name,
    thickness,
    points: Array.from({ length: 41 }, (_, i) => {
      const t = (i / 40) * 2 - 1;
      const [out, side] = [40 * (1 - t * t) - 30, t * 12];
      return way > 0 ? [out, side, 0] : [-out, 0, side];
    }).flat(),
  });
  return [loop(1, 'a'), { ...loop(-1, 'b'), ...extra }];
}

function closest(ropes: Ropes): number {
  const [a, b] = [ropes.points(0), ropes.points(1)];
  const all = new Float64Array([...a, ...b]);
  const out = new Float64Array(6);
  let least = Number.POSITIVE_INFINITY;
  for (let i = 0; i < a.length / 3 - 1; i++) {
    for (let k = 0; k < b.length / 3 - 1; k++) {
      nearest(all, i, a.length / 3 + k, out, 0);
      least = Math.min(least, out[5] as number);
    }
  }
  return least;
}

const run = (ropes: Ropes, rounds: number) => {
  for (let i = 0; i < rounds; i++) ropes.round(0.4);
};

describe.each(Object.values(ROPE_THICKNESS))('strands %f cm thick', (thickness) => {
  it('hold each other in free space, without getting through', () => {
    const ropes = new Ropes(links(thickness), undefined);
    const before = ropes.length;
    run(ropes, 800);
    expect(ropes.length).toBeLessThan(before * 0.95);
    expect(closest(ropes)).toBeGreaterThan(thickness * 0.95);
    // Each loop still reaches past the other one.
    const reach = (strand: number, way: 1 | -1) =>
      Math.max(
        ...ropes
          .points(strand)
          .filter((_, i) => i % 3 === 0)
          .map((x) => x * way),
      );
    expect(reach(0, 1) + reach(1, -1)).toBeGreaterThan(thickness * 0.95);
  });

  it('give the same result twice, however the work is divided', () => {
    const [one, other] = [1, 2].map(() => createPull3D(links(thickness), cylinder));
    one?.pull({ rounds: 300 });
    for (let i = 7; i < 300; i += 7) other?.pull({ rounds: i });
    other?.pull({ rounds: 300 });
    expect(one?.strands()).toEqual(other?.strands());
  });

  it('keep points that stay, and give way only as far as their length allows', () => {
    const [a, b] = links(thickness) as [StrandInput, StrandInput];
    const even = resample(Float64Array.from(b.points), 60);
    const limit = lengthOf(even, 0, 61);
    const stays = new Uint8Array(61);
    stays[20] = 1;
    const ropes = new Ropes([a, { ...b, points: even, stays, limit }], undefined);
    run(ropes, 600);
    const points = ropes.points(1);
    const at = ropes.staying(1).indexOf(1);
    expect(points.slice(at * 3, at * 3 + 3)).toEqual(even.slice(60, 63));
    expect(lengthOf(points, 0, points.length / 3)).toBeLessThan(limit * 1.05);
  });
});

it('grows thin strands to their full thickness without pulling them', () => {
  const [a, b] = links(0.2) as [StrandInput, StrandInput];
  const growing = [a, b].map((strand) => {
    const points = resample(Float64Array.from(strand.points), 300);
    return { ...strand, points, stays: new Uint8Array(301), growsTo: { points, thickness: 1.6 } };
  });
  const pull = createPull3D(growing, undefined);
  expect(pull.state.ready).toBe(false);
  pull.pull({ rounds: 100 });
  expect(pull.state).toMatchObject({ ready: true, amount: 0 });
});
