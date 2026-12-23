import type { Network, Opening } from '../model/network.ts';
import type { Pull } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { layRopes, type RopeLine } from './layRopes.ts';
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
    if (own.length === 0) return line;
    const points = line.points.slice();
    for (const { between, points: opened } of own) {
      const section = line.sections.find((s) => s.from === between[0] && s.to === between[1]);
      if (section) points.set(opened, section.first * 3);
    }
    return { ...line, points };
  });
}

/** A later pull on the same section moves it away from where the tightened rope left it. */
function isCurrent(opening: Opening, pulls: readonly Pull[]): boolean {
  const now = pulls.find((pull) => isSame(opening, pull));
  return JSON.stringify(now) === JSON.stringify(opening.pull);
}

function isSame(a: Pick<Pull, 'rope' | 'between'>, b: Pick<Pull, 'rope' | 'between'>): boolean {
  return a.rope === b.rope && a.between[0] === b.between[0] && a.between[1] === b.between[1];
}
