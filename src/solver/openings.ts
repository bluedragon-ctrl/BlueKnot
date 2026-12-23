import type { Network, Opening } from '../model/network.ts';
import type { Pull } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { layRopes, type RopeLine, type SectionLine } from './layRopes.ts';
import { type SettleResult, settle } from './settle.ts';

/**
 * Settles all ropes of a network. Sections that a tightened rope holds open stay as they are,
 * unless the user pulled them after that. `taut` counts all pulls of the network.
 */
export function settleNetwork(network: Network, part: ShapePart): SettleResult {
  const openings = currentOpenings(network);
  const pulls = network.pulls.filter((pull) => !openings.some((o) => isSame(o, pull)));
  const result = settle(network, part, withOpenings(layRopes(network, part), openings), pulls);
  const taut = result.taut.map((i) => network.pulls.indexOf(pulls[i] as Pull));
  return { ...result, taut };
}

/** Sections held open, without those the user pulled after that. */
export function currentOpenings({ openings = [], pulls }: Network): readonly Opening[] {
  return openings.filter((opening) => isCurrent(opening, pulls));
}

/** The same lines, with some sections lying as they were left by a tightened rope. */
export function withOpenings(
  lines: readonly RopeLine[],
  openings: readonly Opening[],
): readonly RopeLine[] {
  if (openings.length === 0) return lines;
  return lines.map((line) => {
    const own = openings.filter((o) => o.rope === line.rope);
    return own.length === 0 ? line : replaceSections(line, own);
  });
}

/** An opening made in 3D has more points than the section as it was laid. */
function replaceSections(line: RopeLine, openings: readonly Opening[]): RopeLine {
  const strands = openings.find((o) => o.space)?.space?.length ?? 0;
  const points: number[] = [];
  const space = Array.from({ length: strands }, (): number[] => []);
  const known: number[] = [];
  const sections: SectionLine[] = [];
  for (const section of line.sections) {
    const { from, to, first, last } = section;
    const opening = openings.find((o) => o.between[0] === from && o.between[1] === to);
    const laid = line.points.subarray(first * 3, (last + 1) * 3);
    const own = opening?.points ?? laid;
    // Neighbouring sections share a point.
    const skip = sections.length > 0 ? 1 : 0;
    const start = known.length - skip;
    for (let i = skip * 3; i < own.length; i++) points.push(own[i] as number);
    space.forEach((all, s) => {
      const strand = opening?.space?.[s] ?? own;
      for (let i = skip * 3; i < own.length; i++) all.push(strand[i] as number);
    });
    for (let i = skip; i < own.length / 3; i++) known.push(opening?.space ? 1 : 0);
    if (skip && opening?.space) {
      known[start] = 1;
      space.forEach((all, s) => {
        for (let k = 0; k < 3; k++) all[start * 3 + k] = opening.space?.[s]?.[k] as number;
      });
    }
    sections.push({ ...section, first: start, last: known.length - 1 });
  }
  return {
    ...line,
    points: Float64Array.from(points),
    sections,
    ...(strands > 0 && {
      space: { strands: space.map((all) => Float64Array.from(all)), known: Uint8Array.from(known) },
    }),
  };
}

/** A later pull on the same section moves it away from where the tightened rope left it. */
function isCurrent(opening: Opening, pulls: readonly Pull[]): boolean {
  const now = pulls.find((pull) => isSame(opening, pull));
  return JSON.stringify(now) === JSON.stringify(opening.pull);
}

function isSame(a: Pick<Pull, 'rope' | 'between'>, b: Pick<Pull, 'rope' | 'between'>): boolean {
  return a.rope === b.rope && a.between[0] === b.between[0] && a.between[1] === b.between[1];
}
