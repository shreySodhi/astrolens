/**
 * Reference-frame rotations.
 *
 * The design decision that makes this cheap: a star's equatorial position never changes, so
 * its unit vector is precomputed once at catalog-build time. Per frame we build ONE 3x3
 * matrix that carries a J2000 equatorial vector all the way into view space:
 *
 *     R_total = R_view(az, alt, roll) * M_enu(lst, lat) * P_precess(jd)
 *
 * Each star then costs a single mat-vec and one divide. No per-star trigonometry, ever.
 *
 * Frames, in order:
 *   EQ-J2000  x -> (RA 0, Dec 0), z -> north celestial pole
 *   EQ-date   same, precessed to the current epoch
 *   ENU       x -> East, y -> North, z -> Up  (observer-local)
 *   VIEW      x -> screen right, y -> screen up, z -> boresight (into the sky)
 */

import { type Mat3, multiply } from './mat3.js';
import { julianCenturies } from './time.js';

/** Convert equatorial (RA, Dec) in radians to a J2000 unit vector. */
export function equatorialToVector(raRad: number, decRad: number, out: Float64Array): Float64Array {
  const cd = Math.cos(decRad);
  out[0] = cd * Math.cos(raRad);
  out[1] = cd * Math.sin(raRad);
  out[2] = Math.sin(decRad);
  return out;
}

/**
 * Equatorial-of-date -> ENU, for an observer at local sidereal time `lst` and latitude `lat`.
 *
 * Rows are East, North, Up. Derived by substituting the hour angle H = LST - RA into the
 * standard alt/az equations and collecting terms in the star's Cartesian components, which
 * removes every per-star trig call:
 *
 *     E = -x*sin(t) + y*cos(t)
 *     N =  z*cos(p) - sin(p)*( x*cos(t) + y*sin(t) )
 *     U =  z*sin(p) + cos(p)*( x*cos(t) + y*sin(t) )
 *
 * Two invariants pin this down (both asserted in test/frames.test.ts):
 *   - at lat = 90 deg, U reduces to sin(dec): altitude equals declination at the pole
 *   - at lat = 0, lst = 0, the star at (RA 0, Dec 0) maps to U = 1, i.e. the zenith
 */
export function equatorialToEnu(out: Mat3, lstRadians: number, latRadians: number): Mat3 {
  const st = Math.sin(lstRadians);
  const ct = Math.cos(lstRadians);
  const sp = Math.sin(latRadians);
  const cp = Math.cos(latRadians);

  out[0] = -st;      out[1] = ct;       out[2] = 0;
  out[3] = -sp * ct; out[4] = -sp * st; out[5] = cp;
  out[6] = cp * ct;  out[7] = cp * st;  out[8] = sp;
  return out;
}

/**
 * ENU -> VIEW, for a boresight at azimuth/altitude with an optional roll about it.
 *
 * Azimuth is measured from North toward East (compass convention). The un-rolled basis
 * vectors are the normalised partial derivatives of the boresight w.r.t. azimuth and
 * altitude, which is what makes `right` point screen-right for an observer looking outward.
 *
 * Positive `roll` corresponds to tilting the head clockwise as seen from behind, which
 * rotates the star field counter-clockwise on the display.
 */
export function enuToView(out: Mat3, azRad: number, altRad: number, rollRad: number): Mat3 {
  const sa = Math.sin(azRad);
  const ca = Math.cos(azRad);
  const se = Math.sin(altRad);
  const ce = Math.cos(altRad);

  // Boresight.
  const fx = ce * sa, fy = ce * ca, fz = se;
  // d(fwd)/d(az), normalised.
  const rx = ca, ry = -sa, rz = 0;
  // d(fwd)/d(alt), already unit length.
  const ux = -se * sa, uy = -se * ca, uz = ce;

  const cr = Math.cos(rollRad);
  const sr = Math.sin(rollRad);

  // Tilting the head clockwise swings the screen-right axis down toward -up, which is why
  // the field appears to counter-rotate.
  out[0] = rx * cr - ux * sr;
  out[1] = ry * cr - uy * sr;
  out[2] = rz * cr - uz * sr;
  out[3] = rx * sr + ux * cr;
  out[4] = ry * sr + uy * cr;
  out[5] = rz * sr + uz * cr;
  out[6] = fx;
  out[7] = fy;
  out[8] = fz;
  return out;
}

/**
 * General precession, mean equinox J2000 -> mean equinox of date (IAU 1976 / Lieske).
 *
 * Worth doing: by 2026 the accumulated shift is ~0.36 deg, which is over a third of a
 * character cell at 0.98 deg/col — visible misregistration, and free to correct since it
 * folds into the same matrix product.
 *
 * Accurate to well under a cell for any date this century; it is not valid across millennia.
 */
export function precessionJ2000ToDate(out: Mat3, jd: number): Mat3 {
  const t = julianCenturies(jd);
  const t2 = t * t;
  const t3 = t2 * t;

  // Arcseconds -> radians.
  const A = Math.PI / (180 * 3600);
  const zeta = (2306.2181 * t + 0.30188 * t2 + 0.017998 * t3) * A;
  const z = (2306.2181 * t + 1.09468 * t2 + 0.018203 * t3) * A;
  const theta = (2004.3109 * t - 0.42665 * t2 - 0.041833 * t3) * A;

  const cZeta = Math.cos(zeta), sZeta = Math.sin(zeta);
  const cZ = Math.cos(z), sZ = Math.sin(z);
  const cTh = Math.cos(theta), sTh = Math.sin(theta);

  out[0] = cZeta * cTh * cZ - sZeta * sZ;
  out[1] = -sZeta * cTh * cZ - cZeta * sZ;
  out[2] = -sTh * cZ;
  out[3] = cZeta * cTh * sZ + sZeta * cZ;
  out[4] = -sZeta * cTh * sZ + cZeta * cZ;
  out[5] = -sTh * sZ;
  out[6] = cZeta * sTh;
  out[7] = -sZeta * sTh;
  out[8] = cTh;
  return out;
}

/** Where the observer is and when. */
export interface Observer {
  /** Radians, north-positive. */
  latRad: number;
  /** Radians, **east-positive**. */
  lonRad: number;
}

/** Where the head is pointing. */
export interface Gaze {
  /** Radians from North toward East. */
  azRad: number;
  /** Radians above the horizon. */
  altRad: number;
  /** Radians of head tilt about the boresight. */
  rollRad: number;
}

/**
 * Builds the single J2000-equatorial -> view matrix for one frame.
 *
 * Scratch matrices are supplied by the caller so this allocates nothing when called at 10 Hz.
 */
export class SkyTransform {
  readonly matrix: Mat3 = new Float64Array(9);
  private readonly precess: Mat3 = new Float64Array(9);
  private readonly enu: Mat3 = new Float64Array(9);
  private readonly view: Mat3 = new Float64Array(9);
  private precessEpochJd = Number.NaN;

  /**
   * @param lst  local sidereal time, radians
   * @param jd   Julian Date, used only for precession
   */
  update(observer: Observer, gaze: Gaze, lst: number, jd: number): Mat3 {
    // Precession moves ~0.014 arcsec/hour, so recomputing it per frame is pure waste.
    // Refresh it only when the epoch has moved by more than a day.
    if (!(Math.abs(jd - this.precessEpochJd) < 1)) {
      precessionJ2000ToDate(this.precess, jd);
      this.precessEpochJd = jd;
    }

    equatorialToEnu(this.enu, lst, observer.latRad);
    enuToView(this.view, gaze.azRad, gaze.altRad, gaze.rollRad);

    multiply(this.matrix, this.enu, this.precess);
    multiply(this.matrix, this.view, this.matrix);
    return this.matrix;
  }
}

/**
 * Direct alt/az for a single object. Not used in the hot loop — this is for tests,
 * calibration and the tap-to-align flow, where clarity beats throughput.
 */
export function altAzOf(
  raRad: number,
  decRad: number,
  lst: number,
  latRad: number,
): { altRad: number; azRad: number } {
  const H = lst - raRad;
  const sinDec = Math.sin(decRad);
  const cosDec = Math.cos(decRad);
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const cosH = Math.cos(H);

  const sinAlt = sinDec * sinLat + cosDec * cosLat * cosH;
  const altRad = Math.asin(Math.max(-1, Math.min(1, sinAlt)));

  const east = -cosDec * Math.sin(H);
  const north = sinDec * cosLat - cosDec * sinLat * cosH;
  let azRad = Math.atan2(east, north);
  if (azRad < 0) azRad += Math.PI * 2;

  return { altRad, azRad };
}
