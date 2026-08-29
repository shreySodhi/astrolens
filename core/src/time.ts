/**
 * Time and sidereal angle.
 *
 * Local Sidereal Time is the hour angle of the vernal equinox at the observer's meridian.
 * It is the single quantity that ties wall-clock UTC + longitude to where the sky is pointing.
 */

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
export const TWO_PI = Math.PI * 2;

/** Wrap into [0, 2*PI). */
export function norm2pi(a: number): number {
  const r = a % TWO_PI;
  return r < 0 ? r + TWO_PI : r;
}

/** Wrap into (-PI, PI]. */
export function normPi(a: number): number {
  const r = norm2pi(a + Math.PI);
  return r - Math.PI;
}

/** Julian Date from a JS Date. Unix epoch 1970-01-01T00:00Z is JD 2440587.5. */
export function julianDate(d: Date): number {
  return d.getTime() / 86_400_000 + 2_440_587.5;
}

export function dateFromJulian(jd: number): Date {
  return new Date((jd - 2_440_587.5) * 86_400_000);
}

/** Julian centuries from the J2000.0 epoch (JD 2451545.0). */
export function julianCenturies(jd: number): number {
  return (jd - 2_451_545.0) / 36_525;
}

/**
 * Greenwich Mean Sidereal Time, radians.
 *
 * IAU 1982 expression. The `d` term is the sidereal day ratio: the sky gains ~360.9856 deg
 * per solar day, not 360, which is the whole reason stars drift ~4 minutes earlier each night.
 */
export function gmstRad(jd: number): number {
  const d = jd - 2_451_545.0;
  const t = d / 36_525;
  const deg =
    280.460_618_37 +
    360.985_647_366_29 * d +
    0.000_387_933 * t * t -
    (t * t * t) / 38_710_000;
  return norm2pi(deg * DEG);
}

/**
 * Local Sidereal Time, radians.
 *
 * @param lonRad observer longitude, **east-positive** (so western hemisphere is negative).
 */
export function lstRad(jd: number, lonRad: number): number {
  return norm2pi(gmstRad(jd) + lonRad);
}

/**
 * Rate at which the sky rotates, radians per second of wall-clock time.
 * ~15.041 arcsec/s. Used to reason about how often a locked view actually needs redrawing.
 */
export const SIDEREAL_RATE_RAD_PER_SEC = (TWO_PI * 1.002_737_909) / 86_400;
