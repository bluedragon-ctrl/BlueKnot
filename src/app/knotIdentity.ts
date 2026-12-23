import type { ShapePart } from '../shapes/shape.ts';
import { mix } from '../solver/crossings.ts';
import type { RopeLine } from '../solver/layRopes.ts';
import { looseRope } from '../solver/looseRopes.ts';
import { isUnder } from '../solver/stackRopes.ts';
import type { Scene } from './tying.ts';

/**
 * Says how the loose rope is tied, whatever its shape. Ropes may slide, and crossings may move past
 * each other, without changing it. Two results that differ belong to ropes tied differently.
 * For tests and tools.
 *
 * Counting crossings is not enough for that: some may come and go without meaning anything, and a
 * knot can come undone while another crossing appears.
 *
 * One thing goes unnoticed: a loop that could only slip off over both ends of the rope, as in a cow
 * hitch. So count its crossings with itself as well.
 */
export interface Tied {
  /** The "determinant" of knot theory: 1 without a knot, 3 for an overhand knot, 5 for a figure-eight. */
  readonly own: number;
  /** How it holds on to the other ropes and the object. Only for comparing. */
  readonly around: string;
  /** How often the rope crosses itself, also where that means nothing. */
  readonly crossings: number;
}

/** Whether a rope is tied as before. The knot needs at least `fewest` crossings with itself. */
export function isStillTied(now: Tied, before: Tied, fewest: number): boolean {
  return now.own === before.own && now.around === before.around && now.crossings >= fewest;
}

/** A rope passing a crossing, seen along that rope. */
export interface Visit {
  readonly rope: string;
  readonly at: number;
  readonly other: string;
  /** Both visits of a crossing have the same number. */
  readonly crossing: number;
  readonly under: boolean;
  /** Which way the lower rope passes, 1 or -1. */
  readonly sign: number;
}

/**
 * The object counts as a rope through its middle. It comes out at the top and lies over everything
 * along the back, so every full turn passes under it.
 */
export const OBJECT = 'object';
export const BACK = 0.5;

/** Calculations are whole numbers modulo a prime, so there is no rounding. */
const PRIME = 1_000_003;
/** Any different numbers would do. One for the loose rope, one for the object, then the others. */
const WEIGHTS = [2, 7, 11, 23, 31, 43, 59, 71];

export function howTied(scene: Scene, part: ShapePart): Tied {
  const visits = findVisits(scene, part);
  const loose = scene.flat.filter((line) => line.along).map((line) => line.rope);
  const others = scene.flat.filter((line) => !line.along).map((line) => line.rope);
  return tiedBy(visits, loose, others);
}

/** The same from the crossings alone, in the order each rope passes them. */
export function tiedBy(
  visits: readonly Visit[],
  loose: readonly string[],
  others: readonly string[],
): Tied {
  const ropes = [...loose, OBJECT, ...others];
  const weight = new Map(ropes.map((rope, i) => [rope, WEIGHTS[i] as number]));
  const own = visits.filter((v) => loose.includes(v.rope) && loose.includes(v.other));
  return {
    own: determinant(own, loose),
    around: relation(visits, ropes, weight),
    crossings: own.length / 2,
  };
}

/** Every crossing twice, in the order each rope passes them. */
export function findVisits({ network, flat }: Scene, part: ShapePart): Visit[] {
  const visits: Visit[] = [];
  let crossing = 0;
  const add = (
    upper: Omit<Visit, 'crossing' | 'under'>,
    lower: Omit<Visit, 'crossing' | 'under'>,
  ) => {
    visits.push({ ...upper, crossing, under: false }, { ...lower, crossing, under: true });
    crossing++;
  };
  for (const line of flat) {
    const { along, rope } = line;
    if (!along) continue;
    // As tied. Against a blue knot, a rope may be drawn over it although it goes under.
    const { crossings: stored } = looseRope(network, rope);
    const map = flat.map((other) => onMap(other, part));
    const mine = map[flat.indexOf(line)] as MapPoint[];
    for (let i = 0; i < mine.length - 1; i++) {
      const a = mine[i] as MapPoint;
      const step = fromTo(a, mine[i + 1] as MapPoint);
      const toBack = BACK - a.across;
      if (toBack * (toBack - step.across) < 0) {
        const at = i + toBack / step.across;
        const sign = step.across > 0 ? 1 : -1;
        const up = a.up + (step.up * toBack) / step.across;
        add({ rope: OBJECT, at: up, other: rope, sign }, { rope, at, other: OBJECT, sign });
      }
      flat.forEach((other, k) => {
        const theirs = map[k] as MapPoint[];
        const count = other === line ? i - 1 : theirs.length - 1;
        for (let j = 0; j < count; j++) {
          const start = fromTo(a, theirs[j] as MapPoint);
          const theirStep = fromTo(theirs[j] as MapPoint, theirs[j + 1] as MapPoint);
          const area = step.across * theirStep.up - step.up * theirStep.across;
          const s = (start.across * theirStep.up - start.up * theirStep.across) / area;
          const t = (start.across * step.up - start.up * step.across) / area;
          if (!(s >= 0 && s < 1 && t >= 0 && t < 1)) continue;
          const before = other === line ? mix(along, j, t) : undefined;
          const under = isUnder(stored, other.rope, mix(along, i, s), before);
          const sign = area > 0 === under ? 1 : -1;
          const own = { rope, at: i + s, other: other.rope, sign };
          const its = { rope: other.rope, at: j + t, other: rope, sign };
          if (under) add(its, own);
          else add(own, its);
        }
      });
    }
  }
  return visits.sort((a, b) => a.at - b.at);
}

type MapPoint = ReturnType<ShapePart['toMap']>;

function onMap({ points }: RopeLine, part: ShapePart): MapPoint[] {
  return Array.from({ length: points.length / 3 }, (_, i) =>
    part.toMap({
      x: points[i * 3] as number,
      y: points[i * 3 + 1] as number,
      z: points[i * 3 + 2] as number,
    }),
  );
}

/** The shorter way round. */
function fromTo(a: MapPoint, b: MapPoint): MapPoint {
  const across = b.across - a.across;
  return { across: across - Math.round(across), up: b.up - a.up };
}

/** One equation for each crossing. A rope gets a new number wherever it passes under another. */
function equations(
  visits: readonly Visit[],
  ropes: readonly string[],
  weight: (rope: string) => number,
) {
  let pieces = 0;
  const ends: number[] = [];
  const upper = new Map<number, number>();
  const passes: { visit: Visit; from: number; to: number }[] = [];
  for (const rope of ropes) {
    ends.push(pieces);
    for (const visit of visits.filter((v) => v.rope === rope)) {
      if (visit.under) passes.push({ visit, from: pieces, to: ++pieces });
      else upper.set(visit.crossing, pieces);
    }
    ends.push(pieces++);
  }
  const rows = passes.map(({ visit, from, to }) => {
    const row = new Array<number>(pieces).fill(0);
    const [a, b] = visit.sign > 0 ? [from, to] : [to, from];
    const over = upper.get(visit.crossing) as number;
    row[a] = modulo((row[a] as number) + weight(visit.other));
    row[over] = modulo((row[over] as number) + 1 - weight(visit.rope));
    row[b] = modulo((row[b] as number) - 1);
    return row;
  });
  return { rows, ends, pieces };
}

function determinant(visits: readonly Visit[], ropes: readonly string[]): number {
  const { rows } = equations(visits, ropes, () => -1);
  const { size } = solve(rows.map((row) => row.slice(1)));
  // Whether it is positive has no meaning.
  return Math.min(size, PRIME - size);
}

/** What the equations say about the ends of the ropes, which stay where they are. */
function relation(
  visits: readonly Visit[],
  ropes: readonly string[],
  weight: ReadonlyMap<string, number>,
): string {
  const { rows, ends, pieces } = equations(visits, ropes, (rope) => weight.get(rope) as number);
  const width = pieces + ends.length;
  const all = rows.map((row) => [...row, ...ends.map(() => 0)]);
  ends.forEach((piece, i) => {
    const row = new Array<number>(width).fill(0);
    row[piece] = 1;
    row[pieces + i] = PRIME - 1;
    all.push(row);
  });
  const { solved, first } = solve(all);
  return solved
    .filter((_, i) => (first[i] as number) >= pieces)
    .map((row) => row.slice(pieces).join(' '))
    .join(', ');
}

/** Gaussian elimination. `size` is the determinant, for as many rows as columns. */
function solve(matrix: number[][]) {
  const rows = [...matrix];
  const first: number[] = [];
  let size = 1;
  for (let column = 0; column < (rows[0]?.length ?? 0); column++) {
    const done = first.length;
    const found = rows.findIndex((row, i) => i >= done && row[column] !== 0);
    if (found < 0) {
      size = 0;
      continue;
    }
    const row = rows[found] as number[];
    if (found !== done) size = modulo(-size);
    rows[found] = rows[done] as number[];
    size = modulo(size * (row[column] as number));
    const by = inverse(row[column] as number);
    const unit = row.map((x) => modulo(x * by));
    rows[done] = unit;
    rows.forEach((other, i) => {
      const factor = other[column] as number;
      if (i === done || factor === 0) return;
      rows[i] = other.map((x, k) => modulo(x - modulo(factor * (unit[k] as number))));
    });
    first.push(column);
  }
  return { solved: rows.slice(0, first.length), first, size };
}

function modulo(value: number): number {
  return ((value % PRIME) + PRIME) % PRIME;
}

function inverse(value: number): number {
  let result = 1;
  let base = value;
  for (let power = PRIME - 2; power > 0; power = Math.floor(power / 2)) {
    if (power % 2 === 1) result = modulo(result * base);
    base = modulo(base * base);
  }
  return result;
}
