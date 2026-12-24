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

function closest(ropes: Ropes, one = 0, other = 1): number {
  const [a, b] = [ropes.points(one), ropes.points(other)];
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

/** A bow from one end to the other, bulging towards +y. */
const bow = (y: number, z: number, bulge: number) =>
  Array.from({ length: 41 }, (_, i) => {
    const t = (i / 40) * 2 - 1;
    return [t * 20, y + bulge * (1 - t * t), z];
  }).flat();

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
  it('leave a strand without a partner alone, however many points are left out', () => {
    // Two strands of a doubled rope shorten, so the points after theirs are numbered again.
    const ropes = new Ropes(
      [
        { name: 'p', partner: 'q', thickness, points: bow(0, 0, 25) },
        { name: 'q', partner: 'p', thickness, points: bow(0, 3 * thickness, 25) },
        { name: 'alone', thickness, points: bow(-40, 0, 0) },
      ],
      undefined,
    );
    const before = ropes.size;
    run(ropes, 600);
    expect(ropes.size).toBeLessThan(before * 0.9);
    const points = ropes.points(2);
    const aside = points.map((value, i) => [0, value + 40, value][i % 3] as number);
    expect(Math.max(...aside.map(Math.abs))).toBeLessThan(1e-6);
  });

  it('keep to their length while another strand drops points', () => {
    const [a, b] = links(thickness) as [StrandInput, StrandInput];
    const even = resample(Float64Array.from(b.points), 60);
    const limit = lengthOf(even, 0, 61);
    const limited = { ...b, points: even, stays: new Uint8Array(61), limit };
    // Far away, and listed first, so that its points are numbered before the others.
    const far = { name: 'far', thickness, points: bow(200, 0, 60) };
    const ropes = new Ropes([far, a, limited], undefined);
    let longest = 0;
    for (let i = 0; i < 1500; i++) {
      ropes.round(0.4);
      const points = ropes.points(2);
      longest = Math.max(longest, lengthOf(points, 0, points.length / 3));
    }
    // The same margin as above, for the moment in which a loop meets the other one.
    expect(longest).toBeLessThan(limit * 1.05);
  });

  it('rest until another strand reaches them, and then give way together', () => {
    const line = (y: number) => {
      const points = resample(Float64Array.from(bow(y, 0, 0)), 60);
      return { thickness, points, stays: new Uint8Array(61), limit: 44 };
    };
    // A loop from below closes over two strands that lie side by side. A third one lies apart.
    const loop = Array.from({ length: 41 }, (_, i) => {
      const t = (i / 40) * 2 - 1;
      return [0, 30 * (1 - t * t) - 20, t * 12];
    }).flat();
    const ropes = new Ropes(
      [
        { name: 'loop', thickness, points: loop },
        { name: 'near', ...line(0) },
        { name: 'behind', ...line(-thickness) },
        { name: 'apart', ...line(60) },
      ],
      undefined,
    );
    const middle = (strand: number) => {
      const points = ropes.points(strand);
      return points[Math.floor(points.length / 6) * 3 + 1] as number;
    };
    let most = 0;
    for (let i = 0; i < 1200; i++) {
      ropes.round(0.4);
      if (middle(1) > -1e-6) most = Math.max(most, ropes.resting);
    }
    expect(most).toBe(3);
    expect(ropes.resting).toBeGreaterThanOrEqual(1);
    expect(middle(1)).toBeLessThan(-1);
    expect(middle(2)).toBeLessThan(-1);
    expect(middle(3)).toBeCloseTo(60, 6);
    expect(closest(ropes, 0, 1)).toBeGreaterThan(thickness * 0.95);
    expect(closest(ropes, 1, 2)).toBeGreaterThan(thickness * 0.95);
  });

  it('come apart when they start exactly through each other', () => {
    const line = (from: number[], to: number[]) =>
      Array.from({ length: 41 }, (_, i) =>
        from.map((value, axis) => value + (((to[axis] as number) - value) * i) / 40),
      ).flat();
    const ropes = new Ropes(
      [
        { name: 'a', thickness, points: line([-14, 0, 0], [14, 0, 0]) },
        { name: 'b', thickness, points: line([0, 0, -14], [0, 0, 14]) },
      ],
      undefined,
    );
    run(ropes, 200);
    expect(closest(ropes)).toBeGreaterThan(thickness * 0.95);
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
