import type { RopeSpec } from '../model/tie.ts';

/** Sharpest bend of a strand's centre line, compared to its thickness. */
const SHARPEST = 1;
/**
 * Straight distance between two places on a circle of radius 1, for each 30 degrees of rope between
 * them. Fixed numbers, as browsers can calculate them slightly differently.
 */
const CHORDS = [0, 0.51764, 1, Math.SQRT2, 1.73205, 1.93185, 2] as const;
const STEP = 0.523599;

/**
 * Radius below which a rope's centre line does not bend, in centimetres. The inner strand of a
 * doubled rope bends more sharply than the centre line, and would otherwise fold back.
 */
export function bendRadius(rope: RopeSpec): number {
  return (SHARPEST + (rope.strands - 1) / 2) * rope.thickness;
}

/**
 * Opens bends that are too sharp, by moving the rope on both sides of them apart.
 *
 * Two places on a rope cannot be closer together than on a circle of the smallest radius, up to
 * half a turn. `isFree` says which points can move, and none moves more than `limit` for one pair.
 * Going through the rope `backwards` every other time treats both ends alike.
 */
export function keepRound(
  points: Float64Array,
  first: number,
  last: number,
  radius: number,
  isFree: (index: number) => boolean,
  limit: number,
  backwards = false,
): void {
  const half = STEP * (CHORDS.length - 1) * radius;
  const way = backwards ? -1 : 1;
  for (let i = backwards ? last : first; backwards ? i > first : i < last; i += way) {
    let along = 0;
    for (let k = i + way; k >= first && k <= last; k += way) {
      along += distance(points, k - way, k);
      if (along > half) break;
      const apart = distance(points, i, k);
      const step = along / radius / STEP;
      const n = Math.min(Math.floor(step), CHORDS.length - 2);
      const from = CHORDS[n] as number;
      const least = (from + ((CHORDS[n + 1] as number) - from) * (step - n)) * radius;
      const missing = least - apart;
      if (missing <= 0 || apart < 1e-9) continue;
      const [mine, theirs] = [isFree(i) ? 1 : 0, isFree(k) ? 1 : 0];
      if (mine + theirs === 0) continue;
      const push = Math.min(missing / (mine + theirs), limit) / apart;
      for (let axis = 0; axis < 3; axis++) {
        const a = points[i * 3 + axis] as number;
        const b = points[k * 3 + axis] as number;
        points[i * 3 + axis] = a - (b - a) * push * mine;
        points[k * 3 + axis] = b + (b - a) * push * theirs;
      }
    }
  }
}

function distance(points: Float64Array, a: number, b: number): number {
  const x = (points[b * 3] as number) - (points[a * 3] as number);
  const y = (points[b * 3 + 1] as number) - (points[a * 3 + 1] as number);
  const z = (points[b * 3 + 2] as number) - (points[a * 3 + 2] as number);
  return Math.sqrt(x * x + y * y + z * z);
}

/**
 * Slides points along the rope until each is halfway between its neighbours. The shape stays the
 * same. Pushing crowds points together, and a bend cannot be measured between crowded points.
 */
export function spreadEvenly(
  points: Float64Array,
  first: number,
  last: number,
  isFree: (index: number) => boolean,
  backwards = false,
): void {
  for (let n = first + 1; n < last; n++) {
    const i = backwards ? first + last - n : n;
    if (!isFree(i)) continue;
    const before = distance(points, i - 1, i);
    const after = distance(points, i, i + 1);
    // Along the longer piece, so the point stays on the rope.
    const towards = after > before ? i + 1 : i - 1;
    const size = Math.max(before, after);
    if (size < 1e-9) continue;
    const share = Math.abs(after - before) / 2 / size;
    for (let axis = 0; axis < 3; axis++) {
      const a = points[i * 3 + axis] as number;
      points[i * 3 + axis] = a + ((points[towards * 3 + axis] as number) - a) * share;
    }
  }
}
