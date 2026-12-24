import type { SurfacePosition } from './geometry.ts';

/** A tie as it is saved: what the user decided, never calculated rope positions. */
export interface Tie {
  readonly format: 'blueknot-tie';
  readonly version: 1;
  readonly shape: CylinderSpec;
  readonly ropes: readonly RopeSpec[];
  readonly steps: readonly Step[];
}

export interface CylinderSpec {
  readonly kind: 'cylinder';
  readonly radius: number;
  readonly height: number;
}

/** 1 is a single rope, 2 a doubled one. */
export type Strands = 1 | 2;

export interface RopeSpec {
  readonly id: string;
  /** 2 means a doubled rope: one band for the solver, two strands on screen. */
  readonly strands: Strands;
  /** Diameter of one strand. */
  readonly thickness: number;
  readonly length: number;
}

export type Step =
  | PlaceStep
  | KnotStep
  | PullStep
  | WrapStep
  | TightenStep
  | CleanUpStep
  | PullEndStep
  | MoveStep
  | PinStep
  | UnpinStep
  | LockStep
  | UnlockStep;

/** Lays a rope on the object, held at both ends. */
export interface PlaceStep {
  readonly id: string;
  readonly do: 'place';
  readonly rope: string;
  readonly path: readonly SurfacePosition[];
  /** True when only the start is held, so the other end can be wrapped around the object. */
  readonly loose?: boolean;
}

/** Joins ropes. The knot goes after all nodes already on those ropes, as when tying downwards. */
export interface KnotStep {
  readonly id: string;
  readonly do: 'knot';
  readonly node: string;
  /** From left to right, seen from outside with the ropes running down. */
  readonly ropes: readonly string[];
  readonly at: SurfacePosition;
  /** Extra rope, in centimetres, left in each section above this knot. */
  readonly slack?: number;
}

/** Moves one point of a section towards a place on the surface. */
export interface Pull {
  readonly rope: string;
  readonly between: readonly [from: string, to: string];
  /** Where the section is held: 0 at its first node, 1 at its last. */
  readonly at: number;
  readonly to: SurfacePosition;
}

/** Pulls a section. A later pull on the same section replaces this one. */
export interface PullStep extends Pull {
  readonly id: string;
  readonly do: 'pull';
  /** Also pulls the matching rope on the other side of the knots. */
  readonly mirror?: boolean;
}

/**
 * Lays the loose part of a rope along the surface. It passes over everything laid before it,
 * except where a crossing says otherwise.
 * The path starts after the last fixed point and replaces the loose part's earlier path, unless
 * `after` is given.
 */
export interface WrapStep {
  readonly id: string;
  readonly do: 'wrap';
  readonly rope: string;
  readonly path: readonly SurfacePosition[];
  readonly crossings?: readonly Crossing[];
  /**
   * Centimetres of the loose part, as it lies now, that stay before this path continues. Used
   * once the rope has been tightened, because the tightened places are not stored. Places in
   * `crossings` then count from there. A negative `with` is a place in what stayed, that many
   * centimetres back.
   */
  readonly after?: number;
}

/** Pulls slack out of the loose part of a rope. Its end stays where it is. */
export interface TightenStep {
  readonly id: string;
  readonly do: 'tighten';
  readonly rope: string;
  /** Rope that came out, in centimetres. Decides when to stop only where `rounds` is missing. */
  readonly amount: number;
  /**
   * For how long the rope was pulled, in rounds of the solver. Repeating as many gives exactly the
   * same rope. Missing in problem reports from the older way of tightening, before 0.14.0.
   */
  readonly rounds?: number;
  /** Pulled until nothing more came out, however long that takes. */
  readonly tight?: boolean;
}

/**
 * Tidies the loose part of a rope as it lies: rounds bends that are too sharp, and moves strands
 * apart that are inside each other. It takes out no slack, and both ends and all pins stay.
 */
export interface CleanUpStep {
  readonly id: string;
  readonly do: 'cleanUp';
  readonly rope: string;
  /**
   * Starts from the crossings instead of from where the strands are, with stiffer rope. Needed where
   * strands went right through each other, or are too tangled. Rope moves more then.
   */
  readonly anew?: boolean;
}

/**
 * Drags the end of a tightened rope, so that the ropes it is hooked on open. The rope keeps its
 * length. What is laid once they are stretched is a `WrapStep` of its own.
 */
export interface PullEndStep {
  readonly id: string;
  readonly do: 'pullEnd';
  readonly rope: string;
  /** Where the hand was, and for how many rounds of the solver the ropes followed it there. */
  readonly hand: readonly { readonly to: SurfacePosition; readonly rounds: number }[];
}

/**
 * Moves a place of the loose part of a rope towards a place on the surface. The rope beside it
 * follows, and the rest stays. Both ends stay too, so the extra rope comes from what is not laid.
 */
export interface MoveStep {
  readonly id: string;
  readonly do: 'move';
  readonly rope: string;
  /** Centimetres of the loose part, as it lies then, before the held place. */
  readonly at: number;
  readonly to: SurfacePosition;
  /** Ropes the held place may pass on its way. It stops at all others that it does not cross. */
  readonly passing?: readonly Passing[];
}

/**
 * Pins a stretch of the loose part of a rope to the surface, so that tightening leaves it there.
 * Moving it by hand takes the pin along. Overlapping pins become one.
 */
export interface PinStep {
  readonly id: string;
  readonly do: 'pin';
  readonly rope: string;
  /** Centimetres of the loose part, as it lies then, before the stretch. */
  readonly from: number;
  /** The same for its end. Equal to `from` for a single place. */
  readonly to: number;
}

/** Removes the pin nearest to a place. */
export interface UnpinStep {
  readonly id: string;
  readonly do: 'unpin';
  readonly rope: string;
  /** Centimetres of the loose part, as it lies then, before the place. */
  readonly at: number;
}

/** A stretch of the loose part of a rope, in centimetres of it as it lies then. */
export interface Stretch {
  readonly from: number;
  readonly to: number;
}

/**
 * Locks a knot: all rope that runs through it stays where it is. Unlike a pin, moving rope beside it
 * by hand does not take it along. It ends when the rope is picked up into the knot.
 */
export interface LockStep {
  readonly id: string;
  readonly do: 'lock';
  readonly rope: string;
  readonly stretches: readonly Stretch[];
}

/** Ends an earlier lock. */
export interface UnlockStep {
  readonly id: string;
  readonly do: 'unlock';
  readonly rope: string;
  /** The `id` of the step that locked the knot. */
  readonly lock: string;
}

/** A place where a held part of a rope passes another rope, or another part of its own. */
export interface Passing {
  readonly rope: string;
  /** Centimetres along that rope where they first meet. For its own rope, as it lay before. */
  readonly at: number;
  /** True when the held part passes underneath. */
  readonly under: boolean;
}

/**
 * Where a wrapped rope meets another rope, or an earlier part of itself.
 *
 * Places along the wrapped rope count its path: 0 is the last fixed point, 1 the first place of
 * the path, 1.5 halfway to the second. Ropes may shift a little later, so the nearest crossing
 * with the same rope applies.
 */
export interface Crossing {
  /** The rope that was there before. */
  readonly rope: string;
  readonly at: number;
  /** Only where a rope meets itself: the place along its earlier part. */
  readonly with?: number;
  /** True when the wrapped rope passes underneath. */
  readonly under: boolean;
  /**
   * One of two crossings that mean nothing: ropes lying almost along each other cross once more
   * and back. It only says which rope is on top there.
   */
  readonly idle?: true;
}

/**
 * Strand diameters the app supports, in centimetres.
 * Everything whose shape depends on the rope is tested at all three.
 */
export const ROPE_THICKNESS = { min: 0.4, mid: 1, max: 1.6 } as const;

/** Width of a rope lying flat. */
export function ropeWidth(rope: RopeSpec): number {
  return rope.strands * rope.thickness;
}
