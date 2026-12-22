import * as THREE from 'three/webgpu';
import type { Network, NetworkNode } from '../model/network.ts';
import { type RopeSpec, ropeWidth } from '../model/tie.ts';
import type { ShapePart } from '../shapes/shape.ts';
import type { RopeLine } from '../solver/layRopes.ts';

const SIDES = 12;

/** Draws ropes and knots from solver output. */
export function createRopes(
  network: Network,
  lines: readonly RopeLine[],
  part: ShapePart,
): THREE.Group {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: 0x2f4f8f, roughness: 0.8 });

  for (const line of lines) {
    const rope = network.ropes.get(line.rope);
    if (!rope) throw new Error(`Unknown rope "${line.rope}"`);
    for (let strand = 0; strand < rope.strands; strand++) {
      const offset = (strand - (rope.strands - 1) / 2) * rope.thickness;
      addStrand(group, strandPoints(line, offset, part), rope.thickness / 2, material);
    }
  }
  for (const node of network.nodes.values()) {
    if (node.kind === 'knot') addKnot(group, node, network, part, material);
  }
  return group;
}

/** Moves the rope's centre line sideways along the surface to get one strand. */
function strandPoints(line: RopeLine, offset: number, part: ShapePart): THREE.Vector3[] {
  const centre = Array.from({ length: line.points.length / 3 }, (_, i) =>
    new THREE.Vector3().fromArray(line.points, i * 3),
  );
  return centre.map((point, i) => {
    const next = centre[Math.min(i + 1, centre.length - 1)] as THREE.Vector3;
    const previous = centre[Math.max(i - 1, 0)] as THREE.Vector3;
    const { x, y, z } = part.normal(point);
    const sideways = new THREE.Vector3(x, y, z).cross(next.clone().sub(previous)).normalize();
    return point.clone().addScaledVector(sideways, offset);
  });
}

function addStrand(
  group: THREE.Group,
  points: THREE.Vector3[],
  radius: number,
  material: THREE.Material,
): void {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const tube = new THREE.TubeGeometry(curve, points.length * 2, radius, SIDES);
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

/** A ready-made knot: a rope wound tightly around the ropes it joins. */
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
  const turns = 3;
  const steps = turns * 32;

  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const angle = Math.PI + (i / steps) * turns * 2 * Math.PI;
    return new THREE.Vector3(
      Math.sin(angle) * (width / 2 + thickness * 0.35),
      (0.5 - i / steps) * turns * thickness,
      Math.cos(angle) * thickness,
    );
  });
  const curve = new THREE.CatmullRomCurve3(points);
  const mesh = new THREE.Mesh(
    new THREE.TubeGeometry(curve, steps * 2, thickness / 2, SIDES),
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
