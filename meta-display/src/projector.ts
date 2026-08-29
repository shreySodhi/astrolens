/**
 * Gnomonic projection into the 600x600 pixel plane.
 *
 * Same structure as the character-grid projector in the G2 build, but in continuous pixel
 * space: no cell rounding, a square frustum, a symmetric centre anchor (sub-pixel drawing has
 * no boresight-flicker problem), and the horizon cull folded into the hot loop.
 */

import type { Mat3 } from '@core/mat3.js';
import type { SkyCatalog } from './catalog3.js';
import { CENTER_X, CENTER_Y, HORIZON_SIN_CUT, TAN_HALF, VIEW, Z_CULL } from './config.js';

const SCALE = CENTER_X / TAN_HALF; // px per tangent-plane unit

export interface ProjectedPoint {
  x: number;
  y: number;
  /** False when the direction is behind the view plane or below the horizon. */
  ok: boolean;
}

export class Projector {
  constructor(private readonly cat: SkyCatalog) {}

  /** Projects one J2000 unit vector; `ok` is false behind the plane or below the horizon. */
  project(
    m: Mat3, up: Float64Array, x: number, y: number, z: number, out: ProjectedPoint,
  ): ProjectedPoint {
    if (up[0]! * x + up[1]! * y + up[2]! * z < HORIZON_SIN_CUT) {
      out.ok = false;
      return out;
    }
    const vz = m[6] * x + m[7] * y + m[8] * z;
    if (vz <= 1e-3) {
      out.ok = false;
      return out;
    }
    const vx = m[0] * x + m[1] * y + m[2] * z;
    const vy = m[3] * x + m[4] * y + m[5] * z;
    out.x = CENTER_X + (vx / vz) * SCALE;
    out.y = CENTER_Y - (vy / vz) * SCALE;
    out.ok = true;
    return out;
  }

  /**
   * Star index -> pixel position, false when culled by frustum or horizon.
   *
   * The boresight dot product is computed first and rejected against a precomputed Z_CULL
   * scalar, so a star outside the field costs one comparison and no divide.
   */
  projectStar(m: Mat3, up: Float64Array, i: number, out: ProjectedPoint): boolean {
    const cat = this.cat;
    const x = cat.x[i]!, y = cat.y[i]!, z = cat.z[i]!;
    if (up[0]! * x + up[1]! * y + up[2]! * z < HORIZON_SIN_CUT) return false;
    const vz = m[6] * x + m[7] * y + m[8] * z;
    if (vz <= Z_CULL) return false;
    const px = CENTER_X + ((m[0] * x + m[1] * y + m[2] * z) / vz) * SCALE;
    const py = CENTER_Y - ((m[3] * x + m[4] * y + m[5] * z) / vz) * SCALE;
    if (px < 0 || px >= VIEW.widthPx || py < 0 || py >= VIEW.heightPx) return false;
    out.x = px;
    out.y = py;
    out.ok = true;
    return true;
  }
}
