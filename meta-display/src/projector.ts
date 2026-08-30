/**
 * Gnomonic projection into the 600x600 pixel plane, plus per-constellation bookkeeping.
 *
 * Same structure as the Even build's projector but in continuous pixel space: no cell
 * rounding, square frustum, symmetric center anchor (sub-pixel drawing has no boresight
 * flicker problem), and the horizon cull folded into the hot loop.
 */

import type { Mat3 } from '@core/mat3.js';
import type { SkyCatalog } from '@core/catalog3.js';
import {
  CENTER_X, CENTER_Y, HORIZON_SIN_CUT, TAN_HALF, VIEW, Z_CULL,
  FOCUS_MAX_DEG, FOCUS_HYSTERESIS_DEG,
} from './config.js';

const DEG = Math.PI / 180;
const SCALE = CENTER_X / TAN_HALF; // px per tangent-plane unit
/** Loose frustum margin so lines whose endpoints sit just outside still draw into the edge. */
const EDGE_MARGIN = 1.35;
const Z_CULL_LOOSE = 1 / Math.sqrt(1 + 2 * (TAN_HALF * EDGE_MARGIN) ** 2);
const COS_FOCUS_MAX = Math.cos(FOCUS_MAX_DEG * DEG);
const HYST = FOCUS_HYSTERESIS_DEG * DEG;

export interface ProjectedPoint {
  x: number;
  y: number;
  /** False when the direction is behind the view plane or below the horizon. */
  ok: boolean;
}

export class Projector {
  /** Projected vertex positions, valid where vertexOk[i] === 1. */
  readonly vertexX: Float32Array;
  readonly vertexY: Float32Array;
  /** 1 = in front of the view plane (drawable endpoint). */
  readonly vertexOk: Uint8Array;
  /** 1 = above the horizon. */
  readonly vertexUp: Uint8Array;
  /** Per-constellation best boresight dot (cos of angular distance to nearest vertex). */
  readonly focusScore: Float64Array;

  private focused = -1;

  constructor(private readonly cat: SkyCatalog) {
    this.vertexX = new Float32Array(cat.vertexCount);
    this.vertexY = new Float32Array(cat.vertexCount);
    this.vertexOk = new Uint8Array(cat.vertexCount);
    this.vertexUp = new Uint8Array(cat.vertexCount);
    this.focusScore = new Float64Array(cat.constellations.length);
  }

  /** Projects one J2000 unit vector; `ok` is false behind the plane or below the horizon. */
  project(m: Mat3, up: Float64Array, x: number, y: number, z: number, out: ProjectedPoint): ProjectedPoint {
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

  /** Star index -> pixel position, or null when culled (frustum or horizon). */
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

  /**
   * Projects every constellation vertex and scores each constellation's angular distance to
   * the boresight (over its above-horizon vertices). Call once per frame before drawing.
   */
  projectVertices(m: Mat3, up: Float64Array): void {
    const cat = this.cat;
    const { vertexX, vertexY, vertexOk, vertexUp, focusScore } = this;

    for (let c = 0; c < cat.constellations.length; c++) focusScore[c] = -2;

    for (let c = 0; c < cat.constellations.length; c++) {
      const info = cat.constellations[c]!;
      const end = info.segStart + info.segCount;
      // Vertex range of a constellation is contiguous by construction; walk its segments'
      // endpoints (cheaper than tracking a separate vertex range and always correct).
      for (let s = info.segStart; s < end; s++) {
        for (let side = 0; side < 2; side++) {
          const vi = side === 0 ? cat.segA[s]! : cat.segB[s]!;
          if (vertexOk[vi]) continue; // already projected this frame
          const x = cat.vx[vi]!, y = cat.vy[vi]!, z = cat.vz[vi]!;
          const above = up[0]! * x + up[1]! * y + up[2]! * z >= HORIZON_SIN_CUT;
          const vz = m[6] * x + m[7] * y + m[8] * z;
          vertexUp[vi] = above ? 1 : 0;
          if (vz > 1e-3) {
            vertexX[vi] = CENTER_X + ((m[0] * x + m[1] * y + m[2] * z) / vz) * SCALE;
            vertexY[vi] = CENTER_Y - ((m[3] * x + m[4] * y + m[5] * z) / vz) * SCALE;
            vertexOk[vi] = 1;
          } else {
            vertexOk[vi] = 0;
          }
          if (above && vz > focusScore[c]!) focusScore[c] = vz;
        }
      }
    }
  }

  /** Clears per-frame vertex flags. Call after drawing. */
  endFrame(): void {
    this.vertexOk.fill(0);
    this.vertexUp.fill(0);
  }

  /**
   * Focused constellation for this frame, with hysteresis: the incumbent keeps focus unless a
   * challenger is closer to the boresight by FOCUS_HYSTERESIS_DEG.
   */
  updateFocus(): number {
    const scores = this.focusScore;
    let best = -1;
    let bestScore = COS_FOCUS_MAX;
    for (let c = 0; c < scores.length; c++) {
      if (scores[c]! > bestScore) {
        bestScore = scores[c]!;
        best = c;
      }
    }

    const cur = this.focused;
    if (best === cur) return cur;
    if (best < 0) {
      this.focused = -1;
      return -1;
    }
    if (cur >= 0 && scores[cur]! > COS_FOCUS_MAX) {
      // Both in range: challenger must win by the hysteresis margin.
      const curAngle = Math.acos(Math.min(1, scores[cur]!));
      const bestAngle = Math.acos(Math.min(1, bestScore));
      if (curAngle - bestAngle < HYST) return cur;
    }
    this.focused = best;
    return best;
  }

  /** True when either endpoint is drawable and near the frustum and at least one is above the horizon. */
  segmentDrawable(s: number): boolean {
    const cat = this.cat;
    const a = cat.segA[s]!, b = cat.segB[s]!;
    if (!this.vertexOk[a] || !this.vertexOk[b]) return false;
    if (!this.vertexUp[a] && !this.vertexUp[b]) return false;
    const margin = VIEW.widthPx * (EDGE_MARGIN - 1);
    const inBox = (x: number, y: number): boolean =>
      x > -margin && x < VIEW.widthPx + margin && y > -margin && y < VIEW.heightPx + margin;
    return inBox(this.vertexX[a]!, this.vertexY[a]!) || inBox(this.vertexX[b]!, this.vertexY[b]!);
  }
}

export { Z_CULL_LOOSE };
