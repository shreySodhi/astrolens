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

  /** J2000 -> mean equinox of date. Exposed so the Moon can be carried into the same frame. */
  readonly precess: Mat3 = mat3();
  private readonly enu: Mat3 = mat3();
  private readonly ground: Mat3 = mat3();
  private readonly offset: Mat3 = mat3();
  private precessEpochJd = Number.NaN;
  private hasOffset = false;

  constructor() {
    this.setBoresightOffset(0, 0);
  }

  /**
   * Fixed correction between the head's straight-ahead and what the display actually shows:
   * the boresight sits `azDeg` right of and `altDeg` above head-forward, with `rollDeg` of
   * rotation about the view axis. A star dead ahead of the head then renders left of and
   * below the display center.
   *
   * Roll matters for more than the panel's placement. A mounting-frame mismatch — the glasses
   * reporting orientation in different axes than a phone would — is also just a fixed
   * rotation, and composes here identically. Without a roll term such a frame could not be
   * corrected at all, so this is the escape hatch if the sky comes up rotated on hardware.
   */
  setBoresightOffset(azDeg: number, altDeg: number, rollDeg = 0): void {
    const a = azDeg * DEG;
    const b = altDeg * DEG;
    const r = rollDeg * DEG;
    // Base = R_x(b) * R_y(-a): remaps head-view coords into display-view coords.
    const ca = Math.cos(a), sa = Math.sin(a);
    const cb = Math.cos(b), sb = Math.sin(b);
    const m0 = ca,       m1 = 0,  m2 = -sa;
    const m3 = -sb * sa, m4 = cb, m5 = -sb * ca;
    const m6 = cb * sa,  m7 = sb, m8 = cb * ca;

    // Then roll about the boresight, applied outermost so it turns the finished image.
    const cr = Math.cos(r), sr = Math.sin(r);
    const o = this.offset;
    o[0] = cr * m0 - sr * m3; o[1] = cr * m1 - sr * m4; o[2] = cr * m2 - sr * m5;
    o[3] = sr * m0 + cr * m3; o[4] = sr * m1 + cr * m4; o[5] = sr * m2 + cr * m5;
    o[6] = m6;                o[7] = m7;                o[8] = m8;

    this.hasOffset = azDeg !== 0 || altDeg !== 0 || rollDeg !== 0;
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
