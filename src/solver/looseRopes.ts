import type { SurfacePosition } from '../model/geometry.ts';
import type { InSpace, LooseChange, Network, Opening, Pin, Section } from '../model/network.ts';
import type { Crossing } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { cleanUp } from './cleanUp.ts';
import type { RopeLine } from './layRopes.ts';
import { stillInSpace } from './lift3d.ts';
import { takePart } from './move3d.ts';
import { addPlaces, lengthBefore, placeAt } from './places.ts';
import { type HandPlace, pullEnd } from './pullEnd.ts';
import { distanceBetween, type Route } from './route.ts';
import { tighten3D } from './tighten3d.ts';

/** Pins hold places of the path, so there have to be some this close, in centimetres. */
const SPACING = 0.75;

/** How the loose part of a rope lies. */
export interface LooseRope {
  readonly route: Route;
  readonly crossings: readonly Crossing[];
  /** Sections of other ropes that this one holds open since it was tightened. */
  readonly openings?: readonly Opening[];
  /** Stretches that tightening leaves alone, in order. Pins are apart, but can overlap locks. */
  readonly pins?: readonly Pin[];
  /** Where its strands are, as far as it was tightened and not moved since. */
  readonly space?: InSpace;
}

/** Works out how the other ropes lie, with the pulls and openings of the given network. */
export type SettledRopes = (network: Network) => readonly RopeLine[];

/** Results of earlier changes, so that a new step does not repeat all the work. */
export type LooseCache = Map<string, LooseRope>;

/**
 * Carries out what happened to loose ropes after they were laid, such as tightening.
 * The network returned has the resulting routes, as if they had been laid that way.
 */
export function resolveLooseRopes(
  network: Network,
  part: ShapePart,
  settledRopes: SettledRopes,
  cache: LooseCache = new Map(),
): Network {
  let result = network;
  for (const section of network.sections) {
    const { rope, route, laidEnd, changes = [] } = section;
    if (!route || !laidEnd || changes.length === 0) continue;
    const laid = looseRope(network, rope);
    const before = result;
    let loose: LooseRope = { ...laid, route: { ...laid.route, path: [...route, laidEnd] } };
    const keys = cacheKeys(network, section);
    changes.forEach((change, i) => {
      const key = keys[i] as string;
      loose = cache.get(key) ?? carryOut(change, loose, rope, before, part, settledRopes);
      cache.set(key, loose);
    });
    result = withLooseRope(result, rope, loose);
  }
  return result;
}

/** Keeps a result that is known already, so that the last change is not worked out again. */
export function rememberLooseRope(
  network: Network,
  rope: string,
  loose: LooseRope,
  cache: LooseCache,
): void {
  const section = looseSection(network, rope);
  const key = section && cacheKeys(network, section).at(-1);
  if (key) cache.set(key, loose);
}

/** Changes that are slow to work out. */
const SLOW: ReadonlySet<LooseChange['kind']> = new Set(['tighten', 'pullEnd', 'cleanUp']);

/** Whether something has to be tightened or cleaned up first, which can take seconds. */
export function needsPulling(network: Network, cache: LooseCache): boolean {
  return network.sections.some((section) => {
    if (!section.route || !section.laidEnd) return false;
    const keys = cacheKeys(network, section);
    return section.changes?.some(({ kind }, i) => SLOW.has(kind) && !cache.has(keys[i] as string));
  });
}

/** The results that are known already for a network, to work out the rest elsewhere. */
export function knownResults(network: Network, cache: LooseCache): [string, LooseRope][] {
  return network.sections.flatMap((section) =>
    cacheKeys(network, section).flatMap((key): [string, LooseRope][] => {
      const known = cache.get(key);
      return known ? [[key, known]] : [];
    }),
  );
}

/** One key for each change of a loose rope, made of everything its result depends on. */
function cacheKeys(network: Network, section: Section): string[] {
  const { route, laidEnd, crossings, changes = [] } = section;
  const nodes = [...network.nodes.values()].filter((node) => node.id !== section.to);
  const ropes = [...network.ropes.values()];
  let key = JSON.stringify([ropes, nodes, route, laidEnd, crossings]);
  return changes.map((change) => {
    key += JSON.stringify(change);
    return key;
  });
}

/** How a loose rope lies in a network without unfinished changes. */
export function looseRope(network: Network, rope: string): LooseRope {
  const section = looseSection(network, rope);
  const start = network.nodes.get(section?.from ?? '')?.at;
  const end = network.nodes.get(section?.to ?? '')?.at;
  if (!section?.route || !start || !end) throw new Error(`Rope "${rope}" has no loose end`);
  return {
    route: { start, path: [...section.route, end] },
    crossings: section.crossings ?? [],
    openings: network.openings ?? [],
    pins: section.pins ?? [],
    space: section.space ?? [],
  };
}

/** The same network with a loose rope laid differently. */
export function withLooseRope(network: Network, rope: string, loose: LooseRope): Network {
  const old = looseSection(network, rope);
  const end = network.nodes.get(old?.to ?? '');
  const at = loose.route.path.at(-1);
  if (!old || !end || !at) throw new Error(`Rope "${rope}" has no loose end`);
  const section: Section = {
    rope,
    from: old.from,
    to: old.to,
    slack: old.slack,
    route: loose.route.path.slice(0, -1),
    crossings: loose.crossings,
    pins: loose.pins ?? [],
    space: loose.space ?? [],
  };
  return {
    ...network,
    openings: loose.openings ?? [],
    nodes: new Map(network.nodes).set(end.id, { ...end, at }),
    sections: network.sections.map((s) => (s === old ? section : s)),
  };
}

/** Length of the first places of a route, and the other way round. */
export function lengthOfPlaces(part: ShapePart, { start, path }: Route, count: number): number {
  let total = 0;
  for (let i = 0; i < count; i++) {
    total += distanceBetween(part, path[i - 1] ?? start, path[i] as SurfacePosition);
  }
  return total;
}

/**
 * Crossings for a path that continues after the first `kept` places of another one. Where the rope
 * crosses what stayed, `with` counts back in centimetres. How many places a tightened rope has
 * depends on its thickness and on how it was tightened, so their numbers would not fit later.
 */
export function crossingsAfter(
  part: ShapePart,
  route: Route,
  kept: number,
  crossings: readonly Crossing[],
): Crossing[] {
  const size = lengthBefore(part, route, kept);
  const back = (place: number) =>
    place < kept ? lengthBefore(part, route, place) - size : place - kept;
  return crossings
    .filter((c) => c.at >= kept)
    .map((c) => ({
      ...c,
      at: c.at - kept,
      ...(c.with === undefined ? {} : { with: back(c.with) }),
    }));
}

/** The other way round. */
function crossingsFrom(
  part: ShapePart,
  { start, path }: Route,
  kept: number,
  crossings: readonly Crossing[],
): Crossing[] {
  const placeBefore = (distance: number) => {
    let left = distance;
    for (let i = kept; i > 0; i--) {
      const piece = distanceBetween(part, path[i - 2] ?? start, path[i - 1] as SurfacePosition);
      if (piece >= left) return i - left / (piece || 1);
      left -= piece;
    }
    return 0;
  };
  return crossings.map((c) => ({
    ...c,
    at: c.at + kept,
    ...(c.with === undefined ? {} : { with: c.with < 0 ? placeBefore(-c.with) : c.with + kept }),
  }));
}

function carryOut(
  change: LooseChange,
  before: LooseRope,
  rope: string,
  network: Network,
  part: ShapePart,
  settledRopes: SettledRopes,
): LooseRope {
  if (change.kind === 'tighten') {
    const { pulls, amount, rounds, tight } = change;
    const then = withLooseRope({ ...network, pulls }, rope, before);
    const until = tight ? {} : rounds === undefined ? { amount } : { rounds };
    return tighten3D({ network: then, part, rope, others: settledRopes(then) }, until);
  }
  if (change.kind === 'cleanUp') {
    const start = change.anew ? { ...before, space: [] } : before;
    const then = withLooseRope({ ...network, pulls: change.pulls }, rope, start);
    return cleanUp({ network: then, part, rope, others: settledRopes(then) }, change.anew);
  }
  if (change.kind === 'pullEnd') {
    const then = withLooseRope({ ...network, pulls: change.pulls }, rope, before);
    const others = settledRopes(then).filter((line) => !line.along);
    // With another thickness, there may be nothing left to pull. Then the end just goes there.
    return (
      pullEnd({ network: then, part, rope, others }, change.hand) ??
      endAt(before, (change.hand.at(-1) as HandPlace).to)
    );
  }
  if (change.kind === 'move') {
    const then = withLooseRope({ ...network, pulls: change.pulls }, rope, before);
    const others = settledRopes(then).filter((line) => !line.along);
    return takePart({ network: then, part, rope, others }, change.at)(
      change.to,
      change.passing,
      'stop',
    );
  }
  const after = changeLaid(change, before, part);
  return { ...after, space: stillInSpace(before, after.route) };
}

/** The same rope with its end elsewhere. */
function endAt(before: LooseRope, end: SurfacePosition): LooseRope {
  const { route, space = [] } = before;
  const path = [...route.path.slice(0, -1), end];
  return { ...before, route: { ...route, path }, space: space.slice(0, path.length) };
}

function changeLaid(
  change: Exclude<LooseChange, { kind: 'tighten' | 'cleanUp' | 'move' | 'pullEnd' }>,
  { route, crossings, openings = [], pins = [], space = [] }: LooseRope,
  part: ShapePart,
): LooseRope {
  if (change.kind === 'pin') {
    // Pins hold whole places, so there have to be enough of them.
    const { laid } = addPlaces(part, { route, crossings, openings, pins }, SPACING, space);
    const from = placeAt(part, laid.route, change.from);
    const to = placeAt(part, laid.route, change.to);
    return { ...laid, pins: addPin(laid.pins, { from, to }) };
  }
  if (change.kind === 'lock') {
    const { laid } = addPlaces(part, { route, crossings, openings, pins }, SPACING, space);
    const locked = change.stretches.map(({ from, to }) => ({
      from: placeAt(part, laid.route, from),
      to: placeAt(part, laid.route, to),
      lock: change.id,
    }));
    return { ...laid, pins: inOrder([...laid.pins, ...locked]) };
  }
  if (change.kind === 'unlock') {
    return { route, crossings, openings, pins: pins.filter((pin) => pin.lock !== change.lock) };
  }
  if (change.kind === 'unpin') {
    const at = placeAt(part, route, change.at);
    const removed = nearestPin(pins, at);
    return { route, crossings, openings, pins: pins.filter((pin) => pin !== removed) };
  }
  let kept = 0;
  let passed = 0;
  // Allows for rounding, as the length was measured along the same places.
  while (kept < route.path.length - 1) {
    passed += lengthOfPiece(part, route, kept);
    if (passed > change.after + 1e-6) break;
    kept++;
  }
  return {
    route: { start: route.start, path: [...route.path.slice(0, kept), ...change.path] },
    crossings: [
      ...crossings.filter((c) => c.at < kept),
      ...crossingsFrom(part, route, kept, change.crossings),
    ],
    openings: stillHeld(openings, kept),
    pins: stillPinned(pins, kept),
  };
}

const inOrder = (pins: readonly Pin[]) => [...pins].sort((a, b) => a.from - b.from);

/** Adds a pin, joining it with those it touches. Locks stay separate. */
function addPin(pins: readonly Pin[], pin: Pin): Pin[] {
  const isApart = (other: Pin) =>
    other.lock !== undefined || other.to < pin.from || other.from > pin.to;
  const joined = [pin, ...pins.filter((other) => !isApart(other))];
  const from = Math.min(...joined.map((p) => p.from));
  const to = Math.max(...joined.map((p) => p.to));
  return inOrder([...pins.filter(isApart), { from, to }]);
}

/** The pin closest to a place along the path. Locks do not count. */
export function nearestPin(pins: readonly Pin[], place: number): Pin | undefined {
  const away = ({ from, to }: Pin) => Math.max(from - place, place - to, 0);
  return pins.filter((pin) => !pin.lock).sort((a, b) => away(a) - away(b))[0];
}

/** The lock that holds a place along the path. */
export function lockAt(pins: readonly Pin[], place: number): string | undefined {
  return pins.find((pin) => pin.lock && pin.from <= place && place <= pin.to)?.lock;
}

/** The last place that is pinned or locked, or 0. */
export function lastPinned(pins: readonly Pin[] = []): number {
  return Math.max(0, ...pins.map((pin) => pin.to));
}

/**
 * What is left of the pins when only the first places of a path are kept. A lock ends as soon as
 * rope of its knot is picked up.
 */
export function stillPinned(pins: readonly Pin[], kept: number): readonly Pin[] {
  const open = new Set(pins.filter((pin) => pin.lock && pin.to > kept).map((pin) => pin.lock));
  return pins
    .filter((pin) => pin.from <= kept && !(pin.lock && open.has(pin.lock)))
    .map((pin) => (pin.to <= kept ? pin : { ...pin, to: kept }));
}

/** Sections still held when only the first places of a tightened path are kept. */
export function stillHeld(openings: readonly Opening[], kept: number): readonly Opening[] {
  return openings.every((o) => o.until < kept) ? openings : openings.filter((o) => o.until < kept);
}

function lengthOfPiece(part: ShapePart, { start, path }: Route, index: number): number {
  return distanceBetween(part, path[index - 1] ?? start, path[index] as SurfacePosition);
}

function looseSection(network: Network, rope: string): Section | undefined {
  return network.sections.find((s) => s.rope === rope && s.route);
}
