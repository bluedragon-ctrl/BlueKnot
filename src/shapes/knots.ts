import type { Vec3 } from '../model/geometry.ts';

/** What a knot has to hold together. Sizes are in centimetres. */
export interface KnotSize {
  /** Width of all joined ropes lying side by side. */
  readonly width: number;
  /** Diameter of one strand. */
  readonly thickness: number;
}

/**
 * Centre line of a ready-made knot, around the centre of the ropes it joins.
 * X points right, Y up along the ropes, and Z away from the object.
 */
export type KnotPath = (size: KnotSize) => Vec3[];

const TURNS = 3;
const POINTS_PER_TURN = 48;

/**
 * A rope wound three times around the others: flat over the front, round at the sides.
 * The back is hidden inside the object, where a real knot would be pressed flat.
 */
export const wrapKnot: KnotPath = ({ width, thickness }) => {
  // The winding stays one strand away from the outer strands' centres, so it just touches them.
  const half = (width - thickness) / 2;
  const flat = 2 * half;
  const bend = Math.PI * thickness;
  const around = 2 * (flat + bend);

  // Starts in the middle of the back, so both ends are hidden.
  return Array.from({ length: TURNS * POINTS_PER_TURN + 1 }, (_, i) => {
    const turn = i / POINTS_PER_TURN;
    const y = (TURNS / 2 - turn) * thickness;
    let along = (turn % 1) * around;
    if (along < half) return { x: -along, y, z: -thickness };
    along -= half;
    if (along < bend) {
      const angle = along / thickness;
      return { x: -half - Math.sin(angle) * thickness, y, z: -Math.cos(angle) * thickness };
    }
    along -= bend;
    if (along < flat) return { x: along - half, y, z: thickness };
    along -= flat;
    if (along < bend) {
      const angle = along / thickness;
      return { x: half + Math.sin(angle) * thickness, y, z: Math.cos(angle) * thickness };
    }
    along -= bend;
    return { x: half - along, y, z: -thickness };
  });
};

/** Every ready-made knot. The tests check each one at every rope thickness. */
export const knots: Readonly<Record<string, KnotPath>> = { wrap: wrapKnot };
