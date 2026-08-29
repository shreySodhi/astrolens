/**
 * Row-major 3x3 matrices over Float64Array.
 *
 * Every operation writes into a caller-supplied output, so the per-frame path allocates
 * nothing. Layout:
 *   [ m0 m1 m2 ]
 *   [ m3 m4 m5 ]
 *   [ m6 m7 m8 ]
 */

export type Mat3 = Float64Array;

/** A 3-vector, also Float64Array-backed. */
export type Vec3 = Float64Array;

export function mat3(): Mat3 {
  return new Float64Array(9);
}

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  const v = new Float64Array(3);
  v[0] = x;
  v[1] = y;
  v[2] = z;
  return v;
}

export function identity(out: Mat3): Mat3 {
  out[0] = 1; out[1] = 0; out[2] = 0;
  out[3] = 0; out[4] = 1; out[5] = 0;
  out[6] = 0; out[7] = 0; out[8] = 1;
  return out;
}

/**
 * out = a * b
 *
 * Safe to alias `out` with `a` or `b` — operands are read into locals first.
 */
export function multiply(out: Mat3, a: Mat3, b: Mat3): Mat3 {
  const a0 = a[0], a1 = a[1], a2 = a[2];
  const a3 = a[3], a4 = a[4], a5 = a[5];
  const a6 = a[6], a7 = a[7], a8 = a[8];
  const b0 = b[0], b1 = b[1], b2 = b[2];
  const b3 = b[3], b4 = b[4], b5 = b[5];
  const b6 = b[6], b7 = b[7], b8 = b[8];

  out[0] = a0 * b0 + a1 * b3 + a2 * b6;
  out[1] = a0 * b1 + a1 * b4 + a2 * b7;
  out[2] = a0 * b2 + a1 * b5 + a2 * b8;
  out[3] = a3 * b0 + a4 * b3 + a5 * b6;
  out[4] = a3 * b1 + a4 * b4 + a5 * b7;
  out[5] = a3 * b2 + a4 * b5 + a5 * b8;
  out[6] = a6 * b0 + a7 * b3 + a8 * b6;
  out[7] = a6 * b1 + a7 * b4 + a8 * b7;
  out[8] = a6 * b2 + a7 * b5 + a8 * b8;
  return out;
}

/** out = m * (x, y, z). The one operation in the per-star hot loop. */
export function transform(out: Vec3, m: Mat3, x: number, y: number, z: number): Vec3 {
  out[0] = m[0] * x + m[1] * y + m[2] * z;
  out[1] = m[3] * x + m[4] * y + m[5] * z;
  out[2] = m[6] * x + m[7] * y + m[8] * z;
  return out;
}

/** Transpose of a rotation matrix is its inverse; used for view -> world lookups. */
export function transpose(out: Mat3, m: Mat3): Mat3 {
  const m1 = m[1], m2 = m[2], m5 = m[5];
  out[0] = m[0]; out[1] = m[3]; out[2] = m[6];
  out[3] = m1;   out[4] = m[4]; out[5] = m[7];
  out[6] = m2;   out[7] = m5;   out[8] = m[8];
  return out;
}

export function fromRows(out: Mat3, r0: Vec3, r1: Vec3, r2: Vec3): Mat3 {
  out[0] = r0[0]; out[1] = r0[1]; out[2] = r0[2];
  out[3] = r1[0]; out[4] = r1[1]; out[5] = r1[2];
  out[6] = r2[0]; out[7] = r2[1]; out[8] = r2[2];
  return out;
}

export function dot(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  return ax * bx + ay * by + az * bz;
}
