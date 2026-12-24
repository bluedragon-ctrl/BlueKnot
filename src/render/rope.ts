import * as THREE from 'three/webgpu';
import type { Vec3 } from '../model/geometry.ts';
import type { Network, NetworkNode } from '../model/network.ts';
import { type RopeSpec, ropeWidth } from '../model/tie.ts';
import { wrapKnot } from '../shapes/knots.ts';
import type { ShapePart } from '../shapes/shape.ts';
import { cutLine, pointOfPlace, type RopeLine } from '../solver/layRopes.ts';
import { strandLines } from '../solver/strands.ts';

const SIDES = 12;

const FIXED_COLOUR = 0x2f4f8f;
const LOOSE_COLOUR = 0xa63d2f;
const GRAB_COLOUR = 0xffc247;
const UNDER_COLOUR = 0x35c2a5;
const TAUT_COLOUR = 0xff5a36;
const MARK_COLOUR = 0xff00c8;
const PIN_COLOUR = 0xf6f1e4;
const LOCK_COLOUR = 0xc98877;

/** A stretch of rope that is, or can be, held by the user. */
export interface Highlight {
  readonly rope: string;
  readonly first: number;
  readonly last: number;
  readonly taut: boolean;
  /** The rope goes under what it reaches next. */
  readonly under: boolean;
  /** The stretch is being pinned. */
  readonly pin?: boolean;
}

/** All rope that runs through a knot, by the points of its line. */
export interface KnotHighlight {
  readonly rope: string;
  readonly stretches: readonly { readonly first: number; readonly last: number }[];
}

/** Draws one rope from solver output. */
export function createRope(network: Network, line: RopeLine, part: ShapePart): THREE.Group {
  const group = new THREE.Group();
  const rope = network.ropes.get(line.rope);
  if (!rope) throw new Error(`Unknown rope "${line.rope}"`);
  const loose = network.sections.some((s) => s.rope === line.rope && s.route);
  const material = new THREE.MeshStandardMaterial({
    color: loose ? LOOSE_COLOUR : FIXED_COLOUR,
    roughness: 0.8,
  });
  addStrands(group, rope, line, rope.thickness / 2, part, material);
  if (loose) {
    // Shows where to take the rope, without having to point at it first.
    const handle = new THREE.Mesh(
      new THREE.SphereGeometry(rope.thickness * 1.3, 24, 16),
      new THREE.MeshStandardMaterial({ color: GRAB_COLOUR, roughness: 0.5 }),
    );
    handle.position.fromArray(line.points, line.points.length - 3);
    handle.castShadow = true;
    group.add(handle);
  }
  for (const section of network.sections) {
    if (section.rope !== line.rope) continue;
    for (const { from, to, lock } of section.pins ?? []) {
      const [first, last] = [pointOfPlace(line, from), pointOfPlace(line, to)];
      if (lock) addLocked(group, rope, line, first, last, part);
      else addPin(group, rope, line, first, last, part);
    }
  }
  return group;
}

/** Rope of a locked knot is a little lighter, which is visible without getting in the way. */
function addLocked(
  group: THREE.Group,
  rope: RopeSpec,
  line: RopeLine,
  first: number,
  last: number,
  part: ShapePart,
): void {
  if (last <= first) return;
  const material = new THREE.MeshStandardMaterial({ color: LOCK_COLOUR, roughness: 0.7 });
  addStrands(group, rope, cutLine(line, first, last), (rope.thickness / 2) * 1.03, part, material);
}

/** A light sleeve over a pinned stretch, with a pin at each end of it, or one for a place. */
function addPin(
  group: THREE.Group,
  rope: RopeSpec,
  line: RopeLine,
  first: number,
  last: number,
  part: ShapePart,
): void {
  const material = new THREE.MeshStandardMaterial({
    color: PIN_COLOUR,
    roughness: 0.4,
    // Pins stay easy to find on the dark side of the object.
    emissive: PIN_COLOUR,
    emissiveIntensity: 0.45,
  });
  if (last > first) {
    const stretch = cutLine(line, first, last);
    addStrands(group, rope, stretch, (rope.thickness / 2) * 1.06, part, material);
  }
  // Large enough to find on thin rope.
  const size = 0.45 + rope.thickness * 0.5;
  for (const index of new Set([first, last])) {
    const head = new THREE.Mesh(new THREE.SphereGeometry(size, 24, 16), material);
    const point = new THREE.Vector3().fromArray(line.points, index * 3);
    const { x, y, z } = part.normal(point);
    head.position.copy(point).addScaledVector(new THREE.Vector3(x, y, z), rope.thickness / 2);
    head.castShadow = true;
    group.add(head);
  }
}

/** Draws a slightly thicker, bright rope over a stretch of rope. */
export function createHighlight(
  network: Network,
  line: RopeLine,
  { first, last, taut, under, pin }: Highlight,
  part: ShapePart,
): THREE.Group {
  const group = new THREE.Group();
  const rope = network.ropes.get(line.rope) as RopeSpec;
  const material = new THREE.MeshStandardMaterial({
    color: pin ? PIN_COLOUR : taut ? TAUT_COLOUR : under ? UNDER_COLOUR : GRAB_COLOUR,
    roughness: 0.6,
  });
  const stretch = cutLine(line, first, last);
  addStrands(group, rope, stretch, (rope.thickness / 2) * 1.12, part, material);
  if (line.along && last === line.along.length - 1) {
    // Covers the handle, which keeps its own colour underneath.
    const handle = new THREE.Mesh(
      new THREE.SphereGeometry(rope.thickness * 1.35, 24, 16),
      material,
    );
    handle.position.fromArray(line.points, last * 3);
    group.add(handle);
  }
  return group;
}

/** Draws slightly thicker, bright rope over a whole knot. */
export function createKnotHighlight(
  network: Network,
  line: RopeLine,
  { stretches }: KnotHighlight,
  part: ShapePart,
): THREE.Group {
  const group = new THREE.Group();
  const rope = network.ropes.get(line.rope) as RopeSpec;
  const material = new THREE.MeshStandardMaterial({ color: GRAB_COLOUR, roughness: 0.6 });
  for (const { first, last } of stretches) {
    const stretch = cutLine(line, first, last);
    addStrands(group, rope, stretch, (rope.thickness / 2) * 1.12, part, material);
  }
  return group;
}

/** A ring around a place on the surface, so that what is inside it stays visible. */
export function createMarker(point: Vec3, part: ShapePart): THREE.Group {
  const group = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(3.5, 0.2, 8, 48),
    // Always on top, because ropes and the round surface would hide parts of it.
    new THREE.MeshBasicMaterial({ color: MARK_COLOUR, depthTest: false, transparent: true }),
  );
  const { x, y, z } = part.normal(point);
  ring.position.set(point.x, point.y, point.z);
  ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(x, y, z));
  ring.renderOrder = 1;
  group.add(ring);
  return group;
}

/** Draws all knots. */
export function createKnots(network: Network, part: ShapePart): THREE.Group {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: FIXED_COLOUR, roughness: 0.8 });

  for (const node of network.nodes.values()) {
    if (node.kind === 'knot') addKnot(group, node, network, part, material);
  }
  return group;
}

/** Frees the graphics memory of ropes that are no longer shown. */
export function disposeRopes(group: THREE.Group): void {
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    object.material.dispose();
  });
}

function addStrands(
  group: THREE.Group,
  rope: RopeSpec,
  line: RopeLine,
  radius: number,
  part: ShapePart,
  material: THREE.Material,
): void {
  for (const strand of strandLines(line, rope, part)) {
    const points = strand.map(({ x, y, z }) => new THREE.Vector3(x, y, z));
    addStrand(group, points, radius, material);
  }
}

function addStrand(
  group: THREE.Group,
  points: THREE.Vector3[],
  radius: number,
  material: THREE.Material,
): void {
  const tube = createTube(points, radius);
  const cap = new THREE.SphereGeometry(radius, SIDES, SIDES);
  const parts: THREE.Mesh[] = [new THREE.Mesh(tube, material)];
  for (const end of [points[0], points.at(-1)]) {
    if (!end) continue;
    const mesh = new THREE.Mesh(cap, material);
    mesh.position.copy(end);
    parts.push(mesh);
  }
  for (const mesh of parts) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

/**
 * A tube through evenly spaced points. Three.js has a general one, but it takes several times as
 * long, which matters for a long rope that is redrawn in every frame of a drag.
 */
function createTube(points: readonly THREE.Vector3[], radius: number): THREE.BufferGeometry {
  // One smooth extra point in the middle of each gap rounds the corners.
  const at = (i: number) => points[Math.min(Math.max(i, 0), points.length - 1)] as THREE.Vector3;
  const path = points.flatMap((point, i) => {
    if (i === points.length - 1) return [point];
    const middle = point
      .clone()
      .add(at(i + 1))
      .multiplyScalar(9 / 16)
      .addScaledVector(at(i - 1), -1 / 16)
      .addScaledVector(at(i + 2), -1 / 16);
    return [point, middle];
  });

  const ring = SIDES + 1;
  const positions = new Float32Array(path.length * ring * 3);
  const normals = new Float32Array(positions.length);
  const circle = Array.from({ length: ring }, (_, side) => {
    const angle = (side / SIDES) * 2 * Math.PI;
    return [Math.cos(angle), Math.sin(angle)] as const;
  });
  const along = new THREE.Vector3();
  const across = new THREE.Vector3();
  const up = new THREE.Vector3();
  let next = 0;
  path.forEach((point, i) => {
    const before = path[Math.max(i - 1, 0)] as THREE.Vector3;
    const after = path[Math.min(i + 1, path.length - 1)] as THREE.Vector3;
    along.subVectors(after, before).normalize();
    // Carrying the direction from ring to ring keeps the tube from twisting.
    across.addScaledVector(along, -across.dot(along));
    if (across.lengthSq() < 1e-6) {
      across.set(Math.abs(along.y) < 0.9 ? 0 : 1, Math.abs(along.y) < 0.9 ? 1 : 0, 0);
      across.addScaledVector(along, -across.dot(along));
    }
    across.normalize();
    up.crossVectors(along, across);
    for (const [c, s] of circle) {
      const x = across.x * c + up.x * s;
      const y = across.y * c + up.y * s;
      const z = across.z * c + up.z * s;
      normals[next] = x;
      normals[next + 1] = y;
      normals[next + 2] = z;
      positions[next] = point.x + x * radius;
      positions[next + 1] = point.y + y * radius;
      positions[next + 2] = point.z + z * radius;
      next += 3;
    }
  });

  const index = new Uint32Array((path.length - 1) * SIDES * 6);
  let corner = 0;
  for (let i = 0; i < path.length - 1; i++) {
    for (let side = 0; side < SIDES; side++) {
      const a = i * ring + side;
      const b = a + ring;
      index.set([a, a + 1, b, b, a + 1, b + 1], corner);
      corner += 6;
    }
  }
  const tube = new THREE.BufferGeometry();
  tube.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  tube.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  tube.setIndex(new THREE.BufferAttribute(index, 1));
  return tube;
}

/** Places a ready-made knot on the ropes it joins. */
function addKnot(
  group: THREE.Group,
  node: NetworkNode,
  network: Network,
  part: ShapePart,
  material: THREE.Material,
): void {
  const ropes = node.ropes.map((id) => network.ropes.get(id) as RopeSpec);
  const thickness = Math.max(...ropes.map((rope) => rope.thickness));
  const width = ropes.reduce((sum, rope) => sum + ropeWidth(rope), 0);
  const points = wrapKnot({ width, thickness }).map(({ x, y, z }) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(points);
  const mesh = new THREE.Mesh(
    new THREE.TubeGeometry(curve, points.length * 2, thickness / 2, SIDES),
    material,
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const surface = part.toPoint(node.at);
  const outward = part.normal(surface);
  mesh.position
    .set(surface.x, surface.y, surface.z)
    .addScaledVector(new THREE.Vector3(outward.x, outward.y, outward.z), thickness / 2);
  mesh.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(outward.x, outward.y, outward.z),
  );
  group.add(mesh);
}
