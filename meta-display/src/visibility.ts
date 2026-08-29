/**
 * How faint a star can the wearer actually see tonight?
 *
 * Star-name labels are drawn only for stars the naked eye can plausibly pick up at the
 * observer's site right now, so the display matches the sky instead of a textbook:
 *
 *   limitingMag = min(catalog limit,
 *                     NELM(sky quality) - clouds - moonlight - twilight)
 *
 *   - sky quality: user-selected Bortle-style class (city / suburb / rural / dark)
 *   - clouds: current cloud-cover fraction from Open-Meteo (null when offline)
 *   - moonlight: the engine's own lunar ephemeris (altitude + illuminated fraction)
 *   - twilight: low-precision solar altitude (Meeus ch. 25, truncated — good to ~0.01 deg,
 *     far more than twilight bands need)
 */

import { altAzOf } from '@core/frames.js';
import { julianCenturies, DEG } from '@core/time.js';
import { moonAltAz, moonPhase } from '@core/moon.js';
import { MAG_LIMIT } from './config.js';

export type SkyQuality = 'city' | 'suburb' | 'rural' | 'dark';

export const SKY_QUALITIES: Array<{ id: SkyQuality; label: string; nelm: number }> = [
  { id: 'city', label: 'City', nelm: 4.0 },
  { id: 'suburb', label: 'Suburb', nelm: 4.8 },
  { id: 'rural', label: 'Rural', nelm: 5.8 },
  { id: 'dark', label: 'Dark site', nelm: 6.5 },
];

export function nelmOf(q: SkyQuality): number {
  return SKY_QUALITIES.find((s) => s.id === q)?.nelm ?? 4.8;
}

/** Low-precision solar altitude, radians. */
export function sunAltRad(jd: number, latRad: number, lst: number): number {
  const t = julianCenturies(jd);
  const l0 = (280.46646 + 36000.76983 * t) * DEG;
  const m = (357.52911 + 35999.05029 * t) * DEG;
  const c =
    ((1.914602 - 0.004817 * t) * Math.sin(m) + 0.019993 * Math.sin(2 * m)) * DEG;
  const lambda = l0 + c;
  const eps = (23.4393 - 0.013 * t) * DEG;

  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  return altAzOf(ra, dec, lst, latRad).altRad;
}

/** Piecewise-linear interpolation over [angleDeg, penaltyMag] control points. */
function ramp(v: number, pts: ReadonlyArray<readonly [number, number]>): number {
  if (v <= pts[0]![0]) return pts[0]![1];
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i]!;
    const [x0, y0] = pts[i - 1]!;
    if (v <= x1) return y0 + ((v - x0) / (x1 - x0)) * (y1 - y0);
  }
  return pts[pts.length - 1]![1];
}

export interface SkyConditions {
  limitingMag: number;
  /** True when cloud cover makes stargazing pointless (>= 85%). */
  overcast: boolean;
  /** Roughly how many catalogued stars are above the limit right now. */
  starsVisible: number;
  moonAltRad: number;
  moonIlluminated: number;
  sunAltRad: number;
  cloudFrac: number | null;
}

/**
 * Rough count of naked-eye stars brighter than a limiting magnitude over the whole sphere.
 * The classic empirical fit; only about half are above the horizon at once. Used to turn an
 * abstract magnitude into something a person can picture.
 */
export function starsBrighterThan(mag: number): number {
  if (mag < -1) return 0;
  return Math.round(Math.pow(10, 0.44 * mag - 0.2));
}

/** One line describing what tonight actually offers, for the settings screen. */
export function describeConditions(c: SkyConditions): string {
  const RAD_DEG = 180 / Math.PI;
  if (c.sunAltRad * RAD_DEG > -6) return 'daylight — come back after dusk';
  if (c.overcast) return 'overcast — the sky is closed tonight';

  const parts: string[] = [];
  if (c.cloudFrac === null) parts.push('cloud unknown');
  else if (c.cloudFrac < 0.15) parts.push('clear');
  else parts.push(`${Math.round(c.cloudFrac * 100)}% cloud`);

  if (c.moonAltRad > 0 && c.moonIlluminated > 0.25) {
    parts.push(`${Math.round(c.moonIlluminated * 100)}% moon up`);
  }
  parts.push(`mag ${c.limitingMag.toFixed(1)}`);
  parts.push(`~${Math.round(c.starsVisible / 2)} stars`);
  return parts.join(' · ');
}

export function computeConditions(
  jd: number,
  lst: number,
  latRad: number,
  lonRad: number,
  quality: SkyQuality,
  cloudFrac: number | null,
): SkyConditions {
  const sunAlt = sunAltRad(jd, latRad, lst);
  const moon = moonAltAz(jd, { latRad, lonRad }, lst);
  const phase = moonPhase(jd);

  let mag = nelmOf(quality);

  // Cloud is not a linear dimmer. Scattered cloud barely matters — you see between the gaps
  // — while solid overcast ends observing outright. A flat penalty got this badly wrong:
  // it left a fully clouded rural sky at magnitude 4.3, still naming dozens of stars that
  // were not there.
  if (cloudFrac !== null) {
    mag -= ramp(Math.max(0, Math.min(1, cloudFrac)), [
      [0, 0],
      [0.3, 0.2],
      [0.6, 1.0],
      [0.85, 3.0],
      [1.0, 6.5],
    ]);
  }

  if (moon.altRad > 0) {
    // Full moon high in the sky washes out ~2 magnitudes; scale by altitude and phase.
    const altFactor = Math.min(1, moon.altRad / (20 * DEG));
    mag -= 2.2 * phase.illuminated * altFactor;
  }

  // Twilight bands: astronomical (-18) to civil (-6) to daylight.
  mag -= ramp(sunAlt / DEG, [
    [-18, 0],
    [-12, 0.8],
    [-6, 3],
    [0, 6],
    [5, 9],
  ]);

  const limitingMag = Math.min(mag, MAG_LIMIT);
  return {
    limitingMag,
    starsVisible: starsBrighterThan(limitingMag),
    overcast: cloudFrac !== null && cloudFrac >= 0.85,
    moonAltRad: moon.altRad,
    moonIlluminated: phase.illuminated,
    sunAltRad: sunAlt,
    cloudFrac,
  };
}
