import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../model/geometry.ts';
import { buildNetwork, type Network } from '../model/network.ts';
import { createStartingTie } from '../model/startingTie.ts';
import { ROPE_THICKNESS } from '../model/tie.ts';
import { createCylinder } from '../shapes/cylinder.ts';
import { inspectRopes } from './inspect.ts';
import type { RopeLine } from './layRopes.ts';

const cylinder = createCylinder(15, 80);

/** A loose rope going sideways over a fixed one going down, with its centre this much higher. */
function crossed(thickness: number, higher: number, under: boolean) {
  const network = buildNetwork(createStartingTie(thickness));
  const loose = network.sections.find((section) => section.route);
  const crossings = [{ rope: 'L', at: 5.25, under }];
  const own = loose && { ...loose, crossings };
  // Without knots, which are elsewhere on the object.
  const changed: Network = { ...network, nodes: new Map(), sections: own ? [own] : [] };
  const base = 15 + thickness / 2;
  const line = (rope: string, point: (i: number) => Vec3): RopeLine => ({
    rope,
    sections: [],
    points: Float64Array.from(
      Array.from({ length: 11 }, (_, i) => point(i)).flatMap(({ x, y, z }) => [x, y, z]),
    ),
  });
  const fixed = line('L', (i) => ({ x: 0.25, y: i - 5.25, z: base }));
  const wrapped = {
    ...line('P', (i) => ({ x: i - 5, y: 0, z: base + higher })),
    along: Float64Array.from({ length: 11 }, (_, i) => i),
  };
  return inspectRopes(changed, [fixed, wrapped], cylinder);
}

describe.each(Object.entries(ROPE_THICKNESS))('at %s rope thickness', (_, thickness) => {
  it('accepts ropes that just touch, in the stored order', () => {
    expect(crossed(thickness, thickness, false)).toEqual({ overlaps: [], wrongOrder: [] });
    expect(crossed(thickness, -thickness, true)).toEqual({ overlaps: [], wrongOrder: [] });
  });

  it('measures how deep ropes cut into each other, once for each place', () => {
    const { overlaps, wrongOrder } = crossed(thickness, thickness * 0.6, false);
    expect(wrongOrder).toEqual([]);
    expect(overlaps).toHaveLength(1);
    expect(overlaps[0]?.between).toEqual(['L', 'P']);
    expect(overlaps[0]?.depth).toBeCloseTo(0.4, 1);
    expect(Math.abs(overlaps[0]?.point.y ?? 9)).toBeLessThan(2 * thickness);
  });

  it('finds a rope that went through another', () => {
    const { overlaps, wrongOrder } = crossed(thickness, -thickness, false);
    expect(overlaps).toEqual([]);
    expect(wrongOrder).toMatchObject([{ rope: 'P', other: 'L', under: false }]);
  });
});
