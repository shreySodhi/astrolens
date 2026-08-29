/**
 * Lunar ephemeris — the alignment reference for tap-to-align.
 *
 * The Moon is not in the star catalog and cannot be: it moves ~13 deg/day, which is roughly
 * half a character cell per hour. Its position has to be computed per frame.
 *
 * Truncated ELP-2000/82 after Meeus, *Astronomical Algorithms* ch. 47. The leading terms are
 * kept and the tail dropped, giving ~0.03 deg worst case against a 0.98 deg cell — about 3% of
 * a cell, and an order of magnitude below the parallax term below.
 *
 * ## Parallax is the thing that actually matters here
 *
 * The Moon is close enough that where you stand changes where it appears. The geocentric and
 * topocentric directions differ by up to **0.95 deg** — a full character cell horizontally and
 * two thirds of one vertically. Aligning yaw against a geocentric Moon position would bake that
 * error straight into every subsequent bearing, and it would drift with the observer's latitude
 * and the Moon's hour angle, so it would not even present as a constant offset. Everything
 * user-facing therefore goes through `moonTopocentric`.
 *
 * Deliberately omitted: nutation (max 17 arcsec = 0.005 deg) and light-time (~0.7 arcsec). Both
 * are far below one cell.
 */

import { DEG, julianCenturies, norm2pi } from './time.js';
import { altAzOf } from './frames.js';

/** Earth equatorial radius, km (IAU 1976). */
const EARTH_RADIUS_KM = 6378.14;

/**
 * Periodic terms for ecliptic longitude and distance (Meeus table 47.A).
 * Columns: multiples of D, M, M', F; then coefficient of sine (1e-6 deg) and of cosine (1e-3 km).
 */
const LON_DIST_TERMS: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [0, 0, 1, 0, 6288774, -20905355],
  [2, 0, -1, 0, 1274027, -3699111],
  [2, 0, 0, 0, 658314, -2955968],
  [0, 0, 2, 0, 213618, -569925],
  [0, 1, 0, 0, -185116, 48888],
  [0, 0, 0, 2, -114332, -3149],
  [2, 0, -2, 0, 58793, 246158],
  [2, -1, -1, 0, 57066, -152138],
  [2, 0, 1, 0, 53322, -170733],
  [2, -1, 0, 0, 45758, -204586],
  [0, 1, -1, 0, -40923, -129620],
  [1, 0, 0, 0, -34720, 108743],
  [0, 1, 1, 0, -30383, 104755],
  [2, 0, 0, -2, 15327, 10321],
  [0, 0, 1, 2, -12528, 0],
  [0, 0, 1, -2, 10980, 79661],
  [4, 0, -1, 0, 10675, -34782],
  [0, 0, 3, 0, 10034, -23210],
  [4, 0, -2, 0, 8548, -21636],
  [2, 1, -1, 0, -7888, 24208],
  [2, 1, 0, 0, -6766, 30824],
  [1, 0, -1, 0, -5163, -8379],
  [1, 1, 0, 0, 4987, -16675],
  [2, -1, 1, 0, 4036, -12831],
  [2, 0, 2, 0, 3994, -10445],
  [4, 0, 0, 0, 3861, -11650],
  [2, 0, -3, 0, 3665, 14403],
  [0, 1, -2, 0, -2689, -7003],
  [2, 0, -1, 2, -2602, 0],
  [2, -1, -2, 0, 2390, 10056],
];

/** Periodic terms for ecliptic latitude (Meeus table 47.B), coefficient in 1e-6 deg. */
const LAT_TERMS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [0, 0, 0, 1, 5128122],
  [0, 0, 1, 1, 280602],
  [0, 0, 1, -1, 277693],
  [2, 0, 0, -1, 173237],
  [2, 0, -1, 1, 55413],
  [2, 0, -1, -1, 46271],
  [2, 0, 0, 1, 32573],
  [0, 0, 2, 1, 17198],
  [2, 0, 1, -1, 9266],
  [0, 0, 2, -1, 8822],
  [2, -1, 0, -1, 8216],
  [2, 0, -2, -1, 4324],
  [2, 0, 1, 1, 4200],
  [2, 1, 0, -1, -3359],
  [2, -1, -1, 1, 2463],
  [2, -1, 0, 1, 2211],
  [2, -1, -1, -1, 2065],
  [0, 1, -1, -1, -1870],
  [4, 0, -1, -1, 1828],
  [0, 1, 0, 1, -1794],
];

/** Fundamental arguments of the lunar theory, degrees (except `e`, dimensionless). */
export interface MoonArguments {
  /** Moon's mean longitude. */
  lp: number;
  /** Mean elongation of the Moon from the Sun. */
  d: number;
  /** Sun's mean anomaly. */
  m: number;
  /** Moon's mean anomaly. */
  mp: number;
  /** Moon's argument of latitude. */
  f: number;
  /** Eccentricity correction applied to terms involving the Sun's anomaly. */
  e: number;
  a1: number;
  a2: number;
  a3: number;
}

const wrap360 = (x: number): number => {
  const r = x % 360;
  return r < 0 ? r + 360 : r;
};

export function moonArguments(jd: number): MoonArguments {
  const t = julianCenturies(jd);
  const t2 = t * t;
  const t3 = t2 * t;
  const t4 = t3 * t;

  return {
    lp: wrap360(218.3164477 + 481267.88123421 * t - 0.0015786 * t2 + t3 / 538841 - t4 / 65194000),
    d: wrap360(297.8501921 + 445267.1114034 * t - 0.0018819 * t2 + t3 / 545868 - t4 / 113065000),
    m: wrap360(357.5291092 + 35999.0502909 * t - 0.0001536 * t2 + t3 / 24490000),
    mp: wrap360(134.9633964 + 477198.8675055 * t + 0.0087414 * t2 + t3 / 69699 - t4 / 14712000),
    f: wrap360(93.272095 + 483202.0175233 * t - 0.0036539 * t2 - t3 / 3526000 + t4 / 863310000),
    // The Sun's orbital eccentricity is slowly decreasing; terms in M are scaled by this.
    e: 1 - 0.002516 * t - 0.0000074 * t2,
    a1: wrap360(119.75 + 131.849 * t),
    a2: wrap360(53.09 + 479264.29 * t),
    a3: wrap360(313.45 + 481266.484 * t),
  };
}

export interface MoonEcliptic {
  /** Geocentric ecliptic longitude, radians. */
  lonRad: number;
  /** Geocentric ecliptic latitude, radians. */
  latRad: number;
  /** Earth-Moon centre distance, km. */
  distanceKm: number;
}

export function moonEcliptic(jd: number): MoonEcliptic {
  const a = moonArguments(jd);
  const d = a.d * DEG;
  const m = a.m * DEG;
  const mp = a.mp * DEG;
  const f = a.f * DEG;

  let sumL = 0;
  let sumR = 0;
  for (const [cd, cm, cmp, cf, cl, cr] of LON_DIST_TERMS) {
    const arg = cd * d + cm * m + cmp * mp + cf * f;
    // Terms involving the Sun's anomaly are scaled by e (or e^2 for |M| = 2).
    const damp = cm === 0 ? 1 : cm === 1 || cm === -1 ? a.e : a.e * a.e;
    sumL += cl * damp * Math.sin(arg);
    sumR += cr * damp * Math.cos(arg);
  }

  let sumB = 0;
  for (const [cd, cm, cmp, cf, cb] of LAT_TERMS) {
    const arg = cd * d + cm * m + cmp * mp + cf * f;
    const damp = cm === 0 ? 1 : cm === 1 || cm === -1 ? a.e : a.e * a.e;
    sumB += cb * damp * Math.sin(arg);
  }

  // Additive corrections for Venus (A1), Jupiter (A2) and Earth's flattening.
  const a1 = a.a1 * DEG;
  const a2 = a.a2 * DEG;
  const a3 = a.a3 * DEG;
  const lp = a.lp * DEG;
  sumL += 3958 * Math.sin(a1) + 1962 * Math.sin(lp - f) + 318 * Math.sin(a2);
  sumB +=
    -2235 * Math.sin(lp) +
    382 * Math.sin(a3) +
    175 * Math.sin(a1 - f) +
    175 * Math.sin(a1 + f) +
    127 * Math.sin(lp - mp) -
    115 * Math.sin(lp + mp);

  return {
    lonRad: norm2pi((a.lp + sumL / 1e6) * DEG),
    latRad: (sumB / 1e6) * DEG,
    distanceKm: 385000.56 + sumR / 1000,
  };
}

/** Mean obliquity of the ecliptic, radians. Nutation is omitted — see the file header. */
export function meanObliquity(jd: number): number {
  const t = julianCenturies(jd);
  return (23.439291 - 0.0130042 * t - 1.64e-7 * t * t + 5.04e-7 * t * t * t) * DEG;
}

export interface MoonEquatorial {
  /** Right ascension, radians, **mean equinox of date**. */
  raRad: number;
  /** Declination, radians, mean equinox of date. */
  decRad: number;
  distanceKm: number;
}

/**
 * Geocentric equatorial position, mean equinox of date.
 *
 * Note the frame: the star pipeline works in J2000 and applies precession itself, so this must
 * not be fed to `SkyTransform` without conversion. Use `moonVectorJ2000` for rendering, or
 * `moonAltAz` for pointing.
 */
export function moonEquatorial(jd: number): MoonEquatorial {
  const { lonRad, latRad, distanceKm } = moonEcliptic(jd);
  const eps = meanObliquity(jd);

  const sl = Math.sin(lonRad);
  const cl = Math.cos(lonRad);
  const sb = Math.sin(latRad);
  const cb = Math.cos(latRad);
  const se = Math.sin(eps);
  const ce = Math.cos(eps);

  return {
    raRad: norm2pi(Math.atan2(sl * ce - (sb / cb) * se, cl)),
    decRad: Math.asin(sb * ce + cb * se * sl),
    distanceKm,
  };
}

export interface ObserverSite {
  latRad: number;
  /** East-positive. */
  lonRad: number;
  /** Metres above the reference ellipsoid. Zero is fine; it moves the result by << 1 arcsec. */
  elevationM?: number;
}

/**
 * Geocentric position of the observer, in Earth equatorial radii.
 * Accounts for the flattening of the Earth (IAU 1976 ellipsoid).
 */
function observerGeocentric(site: ObserverSite): { rhoSin: number; rhoCos: number } {
  const h = (site.elevationM ?? 0) / (EARTH_RADIUS_KM * 1000);
  const u = Math.atan(0.99664719 * Math.tan(site.latRad));
  return {
    rhoSin: 0.99664719 * Math.sin(u) + h * Math.sin(site.latRad),
    rhoCos: Math.cos(u) + h * Math.cos(site.latRad),
  };
}

/**
 * Topocentric equatorial position — where the Moon actually appears from this spot on Earth.
 *
 * Computed by subtracting the observer's geocentric position vector from the Moon's, rather
 * than through the classical parallax formulae. Same result, but there is no opportunity to
 * get a sign or a quadrant wrong.
 *
 * @param lst local sidereal time, radians
 */
export function moonTopocentric(jd: number, site: ObserverSite, lst: number): MoonEquatorial {
  const geo = moonEquatorial(jd);
  const { rhoSin, rhoCos } = observerGeocentric(site);

  const cd = Math.cos(geo.decRad);
  const mx = geo.distanceKm * cd * Math.cos(geo.raRad);
  const my = geo.distanceKm * cd * Math.sin(geo.raRad);
  const mz = geo.distanceKm * Math.sin(geo.decRad);

  const ox = EARTH_RADIUS_KM * rhoCos * Math.cos(lst);
  const oy = EARTH_RADIUS_KM * rhoCos * Math.sin(lst);
  const oz = EARTH_RADIUS_KM * rhoSin;

  const dx = mx - ox;
  const dy = my - oy;
  const dz = mz - oz;
  const dist = Math.hypot(dx, dy, dz);

  return {
    raRad: norm2pi(Math.atan2(dy, dx)),
    decRad: Math.asin(dz / dist),
    distanceKm: dist,
  };
}

/**
 * Apparent altitude and azimuth of the Moon — the quantity tap-to-align needs.
 *
 * Topocentric throughout: aligning against a geocentric position would introduce up to a full
 * cell of bearing error.
 */
export function moonAltAz(
  jd: number,
  site: ObserverSite,
  lst: number,
): { altRad: number; azRad: number; distanceKm: number } {
  const topo = moonTopocentric(jd, site, lst);
  const { altRad, azRad } = altAzOf(topo.raRad, topo.decRad, lst, site.latRad);
  return { altRad, azRad, distanceKm: topo.distanceKm };
}

/**
 * Angular separation between the geocentric and topocentric directions, radians.
 *
 * Exposed because it is the single largest error term in Moon-based alignment, and worth being
 * able to assert on and display rather than take on faith.
 */
export function parallaxOffset(jd: number, site: ObserverSite, lst: number): number {
  const geo = moonEquatorial(jd);
  const topo = moonTopocentric(jd, site, lst);
  const unit = (ra: number, dec: number): [number, number, number] => {
    const c = Math.cos(dec);
    return [c * Math.cos(ra), c * Math.sin(ra), Math.sin(dec)];
  };
  const g = unit(geo.raRad, geo.decRad);
  const t = unit(topo.raRad, topo.decRad);
  const dot = g[0] * t[0] + g[1] * t[1] + g[2] * t[2];
  return Math.acos(Math.max(-1, Math.min(1, dot)));
}

/** Apparent angular radius of the lunar disc, radians. */
export function angularRadius(distanceKm: number): number {
  // IAU mean radius 1737.4 km.
  return Math.asin(1737.4 / distanceKm);
}

export interface MoonPhase {
  /** Fraction of the disc illuminated, 0 (new) to 1 (full). */
  illuminated: number;
  /** Phase angle Sun-Moon-Earth, radians. */
  phaseAngleRad: number;
  /** True when the Moon is a usable alignment target. */
  usableForAlignment: boolean;
}

/**
 * Illuminated fraction (Meeus ch. 48, low-precision form).
 *
 * Matters operationally: near new moon the disc is both very thin and close to the Sun in the
 * sky, so it is not a target the user can actually centre on. Layer 2 should fall back to a
 * bright star in that case rather than offering an alignment that cannot be performed.
 */
export function moonPhase(jd: number): MoonPhase {
  const a = moonArguments(jd);
  const d = a.d * DEG;
  const m = a.m * DEG;
  const mp = a.mp * DEG;

  // Coefficients are already in degrees; the arguments are radians.
  const iDeg =
    180 -
    a.d -
    6.289 * Math.sin(mp) +
    2.1 * Math.sin(m) -
    1.274 * Math.sin(2 * d - mp) -
    0.658 * Math.sin(2 * d) -
    0.214 * Math.sin(2 * mp) -
    0.11 * Math.sin(d);

  // Phase angle is physically confined to [0, 180]; fold the wrapped value into that range.
  const wrapped = wrap360(iDeg);
  const phaseAngleRad = (wrapped > 180 ? 360 - wrapped : wrapped) * DEG;
  const illuminated = (1 + Math.cos(phaseAngleRad)) / 2;

  return {
    phaseAngleRad,
    illuminated,
    // Below roughly a 10% crescent the Moon is too thin and too near the Sun to aim at.
    usableForAlignment: illuminated >= 0.1,
  };
}

/**
 * Moon direction as a J2000 unit vector, so it can go through the normal render pipeline
 * alongside the star catalog.
 *
 * Applies the inverse of the same precession the catalog relies on. Topocentric, so the drawn
 * position matches where the user actually sees it — which is the whole point when they are
 * about to centre it on the reticle.
 */
export function moonVectorJ2000(
  jd: number,
  site: ObserverSite,
  lst: number,
  precessionMatrix: Float64Array,
  out: Float64Array,
): Float64Array {
  const topo = moonTopocentric(jd, site, lst);
  const cd = Math.cos(topo.decRad);
  const x = cd * Math.cos(topo.raRad);
  const y = cd * Math.sin(topo.raRad);
  const z = Math.sin(topo.decRad);

  // Transpose of a rotation is its inverse: of-date -> J2000.
  const p = precessionMatrix;
  out[0] = p[0]! * x + p[3]! * y + p[6]! * z;
  out[1] = p[1]! * x + p[4]! * y + p[7]! * z;
  out[2] = p[2]! * x + p[5]! * y + p[8]! * z;
  return out;
}
