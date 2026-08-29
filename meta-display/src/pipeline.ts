/**
 * Per-frame transform: J2000 equatorial -> display view.
 *
 * Recomposes the old SkyTransform with two changes:
 *   - the view matrix arrives ready-made from the orientation sensor (no Gaze az/alt/roll)
 *   - a fixed boresight-offset rotation is folded in, because the right-lens panel's optical
 *     center is not the head's straight-ahead axis (monocular display)
 *
 *     total = R_offset * R_view * (M_enu * P_precess)
 *
 * Also exposes the ENU Up axis expressed in J2000 (row 2 of M_enu * P_precess) so the horizon
 * cull is one dot product per point against catalog vectors — no per-point frame changes.
 */

import { type Mat3, mat3, multiply } from '@core/mat3.js';
import { equatorialToEnu, precessionJ2000ToDate } from '@core/frames.js';
import { julianDate, lstRad, DEG } from '@core/time.js';

export class Pipeline {
  /** J2000 -> view, including the boresight offset. */
  readonly total: Mat3 = mat3();
  /** ENU Up expressed in J2000 — dot with a catalog vector for the horizon test. */
  readonly upJ2000 = new Float64Array(3);
  /** Julian date of the last update (reused by visibility/moon computations). */
  jd = Number.NaN;
  /** Local sidereal time of the last update, radians. */
  lst = Number.NaN;

  private readonly precess: Mat3 = mat3();
  private readonly enu: Mat3 = mat3();
  private readonly ground: Mat3 = mat3();
  private readonly offset: Mat3 = mat3();
  private precessEpochJd = Number.NaN;
  private hasOffset = false;

  constructor() {
    this.setBoresightOffset(0, 0);
  }

  /**
   * Display boresight sits `azDeg` right of and `altDeg` above the head's straight-ahead.
   * A star dead ahead of the head then renders left of and below the display centre.
   */
  setBoresightOffset(azDeg: number, altDeg: number): void {
    const a = azDeg * DEG;
    const b = altDeg * DEG;
    // O = R_x(b) * R_y(-a): remaps head-view coords into display-view coords.
    const ca = Math.cos(a), sa = Math.sin(a);
    const cb = Math.cos(b), sb = Math.sin(b);
    const o = this.offset;
    o[0] = ca;       o[1] = 0;   o[2] = -sa;
    o[3] = -sb * sa; o[4] = cb;  o[5] = -sb * ca;
    o[6] = cb * sa;  o[7] = sb;  o[8] = cb * ca;
    this.hasOffset = azDeg !== 0 || altDeg !== 0;
  }

  /** @param view ENU -> head-view rotation (rows: right, up, boresight). */
  update(view: Mat3, latRad: number, lonRad: number, timeMs: number): void {
    const jd = julianDate(new Date(timeMs));
    this.jd = jd;
    this.lst = lstRad(jd, lonRad);

    if (!(Math.abs(jd - this.precessEpochJd) < 1)) {
      precessionJ2000ToDate(this.precess, jd);
      this.precessEpochJd = jd;
    }

    equatorialToEnu(this.enu, this.lst, latRad);
    multiply(this.ground, this.enu, this.precess);

    // Row 2 of ground carries ENU-Up back into J2000 terms.
    this.upJ2000[0] = this.ground[6];
    this.upJ2000[1] = this.ground[7];
    this.upJ2000[2] = this.ground[8];

    multiply(this.total, view, this.ground);
    if (this.hasOffset) multiply(this.total, this.offset, this.total);
  }
}
