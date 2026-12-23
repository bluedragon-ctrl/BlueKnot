import type { SurfacePosition, Vec3 } from '../model/geometry.ts';
import type { ShapePart } from './shape.ts';

const FULL_TURN = 2 * Math.PI;

export interface Cylinder extends ShapePart {
  readonly kind: 'cylinder';
  readonly radius: number;
  readonly height: number;
}

/**
 * An upright cylinder centred on the origin.
 *
 * Surface positions cover its side: `u` is in turns, starting at the front (+Z) and growing
 * towards +X; `v` runs from 0 at the bottom to 1 at the top. The flat ends count for distance
 * and direction, but have no surface positions of their own.
 */
export function createCylinder(radius: number, height: number): Cylinder {
  if (!(radius > 0 && height > 0 && Number.isFinite(radius) && Number.isFinite(height))) {
    throw new RangeError(`Cylinder needs a positive radius and height, got ${radius}, ${height}`);
  }
  const name = 'body';
  const halfHeight = height / 2;

  const cylinder: Cylinder = {
    kind: 'cylinder',
    name,
    radius,
    height,

    distance(point) {
      const side = Math.sqrt(point.x * point.x + point.z * point.z) - radius;
      const end = Math.abs(point.y) - halfHeight;
      const outSide = Math.max(side, 0);
      const outEnd = Math.max(end, 0);
      return Math.sqrt(outSide * outSide + outEnd * outEnd) + Math.min(Math.max(side, end), 0);
    },

    normal(point): Vec3 {
      const fromAxis = Math.sqrt(point.x * point.x + point.z * point.z);
      const side = fromAxis - radius;
      const end = Math.abs(point.y) - halfHeight;
      const up = point.y < 0 ? -1 : 1;
      // On the axis every sideways direction is equally good, so pick the front.
      const outX = fromAxis > 0 ? point.x / fromAxis : 0;
      const outZ = fromAxis > 0 ? point.z / fromAxis : 1;

      if (side > 0 && end > 0) {
        const length = Math.sqrt(side * side + end * end);
        return {
          x: (outX * side) / length,
          y: (up * end) / length,
          z: (outZ * side) / length,
        };
      }
      return side >= end ? { x: outX, y: 0, z: outZ } : { x: 0, y: up, z: 0 };
    },

    toPoint(position) {
      if (position.part !== name) {
        throw new Error(`Cylinder has no part named "${position.part}"`);
      }
      const angle = position.u * FULL_TURN;
      return {
        x: Math.sin(angle) * radius,
        y: (position.v - 0.5) * height,
        z: Math.cos(angle) * radius,
      };
    },

    toSurface(point): SurfacePosition {
      const turns = Math.atan2(point.x, point.z) / FULL_TURN;
      const v = point.y / height + 0.5;
      return {
        part: name,
        u: turns < 0 ? turns + 1 : turns,
        v: Math.min(Math.max(v, 0), 1),
      };
    },

    toMap({ x, y, z }) {
      // Goes around a square instead of the circle, which needs no angles.
      const size = Math.abs(x) + Math.abs(z);
      const turned = size > 0 ? (1 - z / size) / 4 : 0;
      return { across: x < 0 ? 1 - turned : turned, up: y / height };
    },

    lookAt(eye, direction) {
      // Seen from above, the side is a circle. Lines above or below it end up at the rim.
      const a = direction.x * direction.x + direction.z * direction.z;
      if (a === 0) return cylinder.toSurface(eye);
      const nearest = -(eye.x * direction.x + eye.z * direction.z) / a;
      const x = eye.x + direction.x * nearest;
      const z = eye.z + direction.z * nearest;
      const inside = radius * radius - x * x - z * z;
      const t = nearest - Math.sqrt(Math.max(inside, 0) / a);
      return cylinder.toSurface({
        x: eye.x + direction.x * t,
        y: eye.y + direction.y * t,
        z: eye.z + direction.z * t,
      });
    },
  };
  return cylinder;
}
