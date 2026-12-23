import type { SurfacePosition } from '../model/geometry.ts';
import type { LooseChange, Network, Opening, Pin, Section } from '../model/network.ts';
import type { Crossing } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import type { RopeLine } from './layRopes.ts';
import { addPlaces, movePart, placeAt } from './movePart.ts';
import { distanceBetween, type Route } from './route.ts';
import { createTightener, SPACING } from './tighten.ts';

/** How the loose part of a rope lies. */
export interface LooseRope {
  readonly route: Route;
  readonly crossings: readonly Crossing[];
  /** Sections of other ropes that this one holds open since it was tightened. */
  readonly openings?: readonly Opening[];
  /** Stretches that tightening leaves alone, in order and apart from each other. */
  readonly pins?: readonly Pin[];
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

/** One key for each change of a loose rope, made of everything its result depends on. */
function cacheKeys(network: Network, section: Section): string[] {
  const { route, laidEnd, crossings, changes = [] } = section;
  const nodes = [...network.nodes.values()].filter((node) => node.id !== section.to);
  let key = JSON.stringify([[...network.ropes.values()], nodes, route, laidEnd, crossings]);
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

/** Moves crossings along the path, for a path that starts at another place. */
export function renumber(crossings: readonly Crossing[], by: number): Crossing[] {
  return crossings.map((c) => ({
    ...c,
    at: c.at + by,
    ...(c.with === undefined ? {} : { with: c.with + by }),
  }));
}

function carryOut(
  change: LooseChange,
  { route, crossings, openings = [], pins = [] }: LooseRope,
  rope: string,
  network: Network,
  part: ShapePart,
  settledRopes: SettledRopes,
): LooseRope {
  if (change.kind === 'pin') {
    // Pins hold whole places, so there have to be enough of them.
    const { laid } = addPlaces(part, { route, crossings, openings, pins }, SPACING);
    const from = placeAt(part, laid.route, change.from);
    const to = placeAt(part, laid.route, change.to);
    return { ...laid, pins: addPin(laid.pins, { from, to }) };
  }
  if (change.kind === 'unpin') {
    const at = placeAt(part, route, change.at);
    const removed = nearestPin(pins, at);
    return { route, crossings, openings, pins: pins.filter((pin) => pin !== removed) };
  }
  if (change.kind !== 'continue') {
    const then = { ...network, pulls: change.pulls, openings };
    const others = settledRopes(then).filter((line) => !line.along);
    const input = { network: then, part, rope, route, crossings, pins, others };
    if (change.kind === 'move') return movePart(input, change.at, change.to, change.passing);
    const { amount, fromEnd = false } = change;
    return createTightener({ ...input, fromEnd }).tightenTo(amount);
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
    crossings: [...crossings.filter((c) => c.at < kept), ...renumber(change.crossings, kept)],
    openings: stillHeld(openings, kept),
    pins: stillPinned(pins, kept),
  };
}

/** Adds a pin, joining it with those it touches. */
function addPin(pins: readonly Pin[], pin: Pin): Pin[] {
  const isApart = (other: Pin) => other.to < pin.from || other.from > pin.to;
  const joined = [pin, ...pins.filter((other) => !isApart(other))];
  const from = Math.min(...joined.map((p) => p.from));
  const to = Math.max(...joined.map((p) => p.to));
  return [...pins.filter(isApart), { from, to }].sort((a, b) => a.from - b.from);
}

/** The pin closest to a place along the path. */
export function nearestPin(pins: readonly Pin[], place: number): Pin | undefined {
  const away = ({ from, to }: Pin) => Math.max(from - place, place - to, 0);
  return [...pins].sort((a, b) => away(a) - away(b))[0];
}

/** What is left of the pins when only the first places of a path are kept. */
export function stillPinned(pins: readonly Pin[], kept: number): readonly Pin[] {
  return pins
    .filter((pin) => pin.from <= kept)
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
