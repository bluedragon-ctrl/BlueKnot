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

export interface RopeSpec {
  readonly id: string;
  /** 2 means a doubled rope: one band for the solver, two strands on screen. */
  readonly strands: 1 | 2;
  /** Diameter of one strand. */
  readonly thickness: number;
  readonly length: number;
}

export type Step = PlaceStep | KnotStep;

/** Lays a rope on the object, held at both ends. */
export interface PlaceStep {
  readonly id: string;
  readonly do: 'place';
  readonly rope: string;
  readonly path: readonly SurfacePosition[];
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

/**
 * Strand diameters the app supports, in centimetres.
 * Everything whose shape depends on the rope is tested at all three.
 */
export const ROPE_THICKNESS = { min: 0.4, mid: 1, max: 1.6 } as const;

/** Width of a rope lying flat. */
export function ropeWidth(rope: RopeSpec): number {
  return rope.strands * rope.thickness;
}
