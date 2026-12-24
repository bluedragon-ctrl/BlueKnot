import type { Passing } from '../model/tie.ts';

/** What a held rope does when it reaches a rope that it does not cross yet. */
export type Meeting = 'over' | 'under' | 'stop';

/** A stored choice applies to a meeting this close to it along the other rope, in centimetres. */
const SAME_MEETING = 8;
/** Contacts this close to each other along the other rope belong together, in centimetres. */
const TOGETHER = 8;
/** Further away, up to this, a new one still goes the same way as the nearest known one. */
const SAME_WAY = 16;

/** One stretch of another rope that the held rope may pass. */
export interface Passage extends Passing {
  /** The stretch of the other rope touched so far. */
  from: number;
  to: number;
}

export interface Passages {
  readonly meeting: Meeting;
  readonly list: readonly Passage[];
  /** The passage that this place of a rope belongs to. */
  find(rope: string, at: number): Passage | undefined;
  /** A new one, if the held rope may pass here. */
  open(rope: string, at: number): Passage | undefined;
}

/**
 * Keeps track of what a held rope passes over and under in one drag. Known choices come first.
 * Anything else it meets follows `meeting`.
 */
export function createPassages(known: readonly Passing[], meeting: Meeting): Passages {
  const list: Passage[] = [];
  const unused = new Set(known);
  return {
    meeting,
    list,
    find(rope, at) {
      const near = list.filter((p) => Math.max(p.from - at, at - p.to) <= TOGETHER);
      // Within reach of several, the one that was met closest to here counts.
      const passage = nearestTo(near, rope, at, Number.POSITIVE_INFINITY);
      if (passage) {
        passage.from = Math.min(passage.from, at);
        passage.to = Math.max(passage.to, at);
      }
      return passage;
    },
    open(rope, at) {
      const stored = nearestTo(unused, rope, at, SAME_MEETING);
      if (stored) unused.delete(stored);
      else if (meeting === 'stop') return undefined;
      const under = (stored ?? nearestTo(list, rope, at, SAME_WAY))?.under ?? meeting === 'under';
      const passage = { rope, at, under, from: at, to: at };
      list.push(passage);
      return passage;
    },
  };
}

function nearestTo<P extends Passing>(
  all: Iterable<P>,
  rope: string,
  at: number,
  within: number,
): P | undefined {
  let nearest: P | undefined;
  let least = within;
  for (const p of all) {
    const away = Math.abs(p.at - at);
    if (p.rope !== rope || away >= least) continue;
    nearest = p;
    least = away;
  }
  return nearest;
}
