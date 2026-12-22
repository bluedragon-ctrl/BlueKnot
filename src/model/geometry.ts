/** A point or direction in 3D. Units are centimetres, Y is up. */
export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A place on the surface of a named part of a shape. Ties store these, never 3D points. */
export interface SurfacePosition {
  readonly part: string;
  readonly u: number;
  readonly v: number;
}
