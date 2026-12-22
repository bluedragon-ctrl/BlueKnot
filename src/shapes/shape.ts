import type { SurfacePosition, Vec3 } from '../model/geometry.ts';

/** One named piece of an object, for example a cylinder's `body`. */
export interface ShapePart {
  readonly name: string;
  /** Distance to the surface. Negative means the point is inside. */
  distance(point: Vec3): number;
  /** Unit direction pointing away from the surface. */
  normal(point: Vec3): Vec3;
  toPoint(position: SurfacePosition): Vec3;
  toSurface(point: Vec3): SurfacePosition;
  /**
   * Where a line of sight meets the surface. When it misses, the nearest place on the visible
   * edge, so that something dragged past the edge stays there.
   */
  lookAt(eye: Vec3, direction: Vec3): SurfacePosition;
}
