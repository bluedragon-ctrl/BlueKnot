import type { Passing } from '../model/tie.ts';

/** What a held rope does when it reaches a rope that it does not cross yet. */
export type Meeting = 'over' | 'under' | 'stop';

/** A stored choice applies to a meeting this close to it along the other rope, in centimetres. */
const SAME_MEETING = 8;
/** Contacts this close to each other along the other rope belong together, in centimetres. */
const TOGETHER = 3;

/** One stretch of another rope that the held rope may pass. */
export interface Passage extends Passing {
  /** The stretch of the other rope touched so far. */
  from: number;
  to: number;
  /** Whether the held rope really crossed it, at least for a moment. */
  crossed: boolean;
  /** It should go under, but a knot is in the way. */
  blocked: boolean;
}

export interface Passages {
  readonly list: readonly Passage[];
  /** The passage that this place of a rope belongs to, except those in `behind`. */
  find(rope: string, at: number, behind?: ReadonlySet<Passage>): Passage | undefined;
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
    list,
    find(rope, at, behind) {
      let passage: Passage | undefined;
      let nearest = TOGETHER;
      for (const p of list) {
        const away = Math.max(p.from - at, at - p.to, 0);
        if (p.rope !== rope || away >= nearest || behind?.has(p)) continue;
        nearest = away;
        passage = p;
      }
      if (passage) {
        passage.from = Math.min(passage.from, at);
        passage.to = Math.max(passage.to, at);
      }
      return passage;
    },
    open(rope, at) {
      let nearest: Passing | undefined;
      for (const p of unused) {
        const away = p.rope === rope ? Math.abs(p.at - at) : Number.POSITIVE_INFINITY;
        if (away < (nearest ? Math.abs(nearest.at - at) : SAME_MEETING)) nearest = p;
      }
      if (nearest) unused.delete(nearest);
      else if (meeting === 'stop') return undefined;
      const under = nearest?.under ?? meeting === 'under';
      const passage = { rope, at, under, from: at, to: at, crossed: false, blocked: false };
      list.push(passage);
      return passage;
    },
  };
}
