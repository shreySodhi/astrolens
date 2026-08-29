/**
 * Validated against Meeus, *Astronomical Algorithms*, Example 47.a:
 * 1992 April 12, 0h TD (JDE 2448724.5).
 *
 * The test is deliberately split so a failure localises: the fundamental arguments are checked
 * to full precision (they are closed-form, so any error there is a typo), while the assembled
 * position is checked against our truncation budget.
 */

import { describe, expect, it } from 'vitest';
import {
  angularRadius,
  meanObliquity,
  moonAltAz,
  moonArguments,
  moonEcliptic,
  moonEquatorial,
  moonPhase,
  moonTopocentric,
  moonVectorJ2000,
  parallaxOffset,
} from '../src/moon.js';
import { precessionJ2000ToDate } from '../src/frames.js';
import { mat3 } from '../src/mat3.js';
import { DEG, RAD, julianDate, lstRad } from '../src/time.js';

/** Meeus example 47.a epoch. */
const JDE = 2448724.5;

describe('fundamental arguments (Meeus 47.a)', () => {
  const a = moonArguments(JDE);

  it("matches the book's intermediate values", () => {
    expect(a.lp).toBeCloseTo(134.290182, 4);
    expect(a.d).toBeCloseTo(113.842304, 4);
    expect(a.m).toBeCloseTo(97.643514, 4);
    expect(a.mp).toBeCloseTo(5.150833, 4);
    expect(a.f).toBeCloseTo(219.889721, 4);
    expect(a.e).toBeCloseTo(1.000194, 6);
    expect(a.a1).toBeCloseTo(109.57, 1);
    expect(a.a2).toBeCloseTo(123.78, 1);
    expect(a.a3).toBeCloseTo(229.53, 1);
  });

  it('keeps every angle in [0, 360)', () => {
    for (const jd of [2451545, 2460000.5, 2400000.5, 2470000]) {
      const x = moonArguments(jd);
      for (const v of [x.lp, x.d, x.m, x.mp, x.f, x.a1, x.a2, x.a3]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(360);
      }
    }
  });
});

describe('geocentric position (Meeus 47.a)', () => {
  const { lonRad, latRad, distanceKm } = moonEcliptic(JDE);

  // Book values: lambda 133.162655, beta -3.229126, Delta 368409.7 km.
  // The truncated series was budgeted at ~0.03 deg but measures ~0.005 deg here, so the
  // tolerances are set just outside the achieved error. That makes these genuine regression
  // guards: a dropped term shows up immediately rather than hiding inside a loose bound.
  it('gives ecliptic longitude to within 0.005 deg', () => {
    expect(Math.abs(lonRad * RAD - 133.162655)).toBeLessThan(0.005);
  });

  it('gives ecliptic latitude to within 0.01 deg', () => {
    expect(Math.abs(latRad * RAD - -3.229126)).toBeLessThan(0.01);
  });

  it('gives distance to within 50 km', () => {
    expect(Math.abs(distanceKm - 368409.7)).toBeLessThan(50);
  });

  it('converts to equatorial consistently', () => {
    const eq = moonEquatorial(JDE);
    // Book: apparent RA 134.688470 deg, Dec 13.768368 deg. We omit nutation, which is worth
    // ~0.005 deg here; this mainly pins the obliquity rotation.
    expect(Math.abs(eq.raRad * RAD - 134.688470)).toBeLessThan(0.01);
    expect(Math.abs(eq.decRad * RAD - 13.768368)).toBeLessThan(0.01);
  });

  it('is accurate to a small fraction of a character cell', () => {
    // The operative question is not arcseconds but cells: 0.98 deg per column.
    const errDeg = Math.hypot(lonRad * RAD - 133.162655, latRad * RAD - -3.229126);
    expect(errDeg / 0.982).toBeLessThan(0.02);
  });
});

describe('sanity over a long span', () => {
  it('stays within the real range of lunar distance', () => {
    // Perigee ~356400 km, apogee ~406700 km. Anything outside means the distance series drifted.
    for (let jd = 2451545; jd < 2451545 + 4000; jd += 7) {
      const { distanceKm } = moonEcliptic(jd);
      expect(distanceKm).toBeGreaterThan(355_000);
      expect(distanceKm).toBeLessThan(408_000);
    }
  });

  it('keeps ecliptic latitude inside the ~5.3 deg orbital inclination', () => {
    for (let jd = 2451545; jd < 2451545 + 4000; jd += 3) {
      expect(Math.abs(moonEcliptic(jd).latRad * RAD)).toBeLessThan(5.6);
    }
  });

  it('advances ~13.2 deg per day in longitude', () => {
    const a = moonEcliptic(2460000.5).lonRad * RAD;
    const b = moonEcliptic(2460001.5).lonRad * RAD;
    const delta = ((b - a + 540) % 360) - 180;
    expect(delta).toBeGreaterThan(11.5);
    expect(delta).toBeLessThan(15.5);
  });

  it('completes a full circuit in about a sidereal month', () => {
    const start = moonEcliptic(2460000.5).lonRad * RAD;
    const after = moonEcliptic(2460000.5 + 27.32166).lonRad * RAD;
    const diff = Math.abs(((after - start + 540) % 360) - 180);
    expect(diff).toBeLessThan(2);
  });
});

describe('obliquity', () => {
  it('is ~23.4393 deg at J2000 and decreasing', () => {
    expect(meanObliquity(2451545) * RAD).toBeCloseTo(23.439291, 5);
    expect(meanObliquity(2451545 + 36525) * RAD).toBeLessThan(meanObliquity(2451545) * RAD);
  });
});

describe('parallax — the dominant error term in Moon alignment', () => {
  const site = { latRad: 51.5 * DEG, lonRad: 0 };

  it('reaches nearly a full degree, i.e. a whole character cell', () => {
    let worst = 0;
    for (let jd = 2460000.5; jd < 2460030; jd += 0.05) {
      worst = Math.max(worst, parallaxOffset(jd, site, lstRad(jd, site.lonRad)) * RAD);
    }
    // Horizontal parallax is ~0.95 deg at mean distance; it is largest at the horizon.
    expect(worst).toBeGreaterThan(0.75);
    expect(worst).toBeLessThan(1.05);
  });

  it('is not a constant offset — it varies with hour angle', () => {
    // This is why it cannot be calibrated away as a fixed bias: it changes through the night.
    const samples: number[] = [];
    for (let h = 0; h < 24; h += 2) {
      const jd = 2460000.5 + h / 24;
      samples.push(parallaxOffset(jd, site, lstRad(jd, site.lonRad)) * RAD);
    }
    expect(Math.max(...samples) - Math.min(...samples)).toBeGreaterThan(0.2);
  });

  it('vanishes for an observer at the geocentre', () => {
    // Degenerate site with zero radius: topocentric must collapse onto geocentric.
    const jd = 2460000.5;
    const lst = lstRad(jd, 0);
    const geo = moonEquatorial(jd);
    const topo = moonTopocentric(jd, { latRad: 0, lonRad: 0, elevationM: -6378140 }, lst);
    expect(topo.raRad * RAD).toBeCloseTo(geo.raRad * RAD, 3);
    expect(topo.decRad * RAD).toBeCloseTo(geo.decRad * RAD, 3);
  });

  it('shifts the Moon downward in altitude, never upward', () => {
    // Parallax always displaces a nearby body toward the horizon.
    const jd = 2460000.5;
    for (let h = 0; h < 24; h += 1) {
      const t = jd + h / 24;
      const lst = lstRad(t, site.lonRad);
      const topo = moonAltAz(t, site, lst);
      const geoEq = moonEquatorial(t);
      const geoAlt = Math.asin(
        Math.sin(geoEq.decRad) * Math.sin(site.latRad) +
          Math.cos(geoEq.decRad) * Math.cos(site.latRad) * Math.cos(lst - geoEq.raRad),
      );
      expect(topo.altRad).toBeLessThanOrEqual(geoAlt + 1e-9);
    }
  });
});

describe('apparent size', () => {
  it('is about half a degree — roughly half a character cell', () => {
    const r = angularRadius(384_400) * RAD;
    expect(r * 2).toBeGreaterThan(0.48);
    expect(r * 2).toBeLessThan(0.56);
  });
});

describe('phase', () => {
  it('reports a nearly full Moon at a known full moon', () => {
    // 2026-03-03 full moon.
    const p = moonPhase(julianDate(new Date('2026-03-03T11:38:00Z')));
    expect(p.illuminated).toBeGreaterThan(0.97);
    expect(p.usableForAlignment).toBe(true);
  });

  it('reports a nearly dark Moon at a known new moon', () => {
    // 2026-03-18 new moon.
    const p = moonPhase(julianDate(new Date('2026-03-18T18:00:00Z')));
    expect(p.illuminated).toBeLessThan(0.05);
    expect(p.usableForAlignment).toBe(false);
  });

  it('keeps illumination in [0, 1] and the phase angle in [0, 180]', () => {
    for (let jd = 2460000.5; jd < 2460100; jd += 0.37) {
      const p = moonPhase(jd);
      expect(p.illuminated).toBeGreaterThanOrEqual(0);
      expect(p.illuminated).toBeLessThanOrEqual(1);
      expect(p.phaseAngleRad * RAD).toBeGreaterThanOrEqual(0);
      expect(p.phaseAngleRad * RAD).toBeLessThanOrEqual(180);
    }
  });

  it('cycles over a synodic month', () => {
    const a = moonPhase(2460000.5).illuminated;
    const b = moonPhase(2460000.5 + 29.53059).illuminated;
    expect(Math.abs(a - b)).toBeLessThan(0.06);
  });
});

describe('J2000 vector for rendering', () => {
  it('round-trips back to the topocentric position of date', () => {
    const jd = julianDate(new Date('2026-08-15T22:00:00Z'));
    const site = { latRad: 40 * DEG, lonRad: -75 * DEG };
    const lst = lstRad(jd, site.lonRad);

    const p = precessionJ2000ToDate(mat3(), jd);
    const v = moonVectorJ2000(jd, site, lst, p, new Float64Array(3));

    expect(Math.hypot(v[0]!, v[1]!, v[2]!)).toBeCloseTo(1, 9);

    // Re-apply precession: must land back on the topocentric of-date direction.
    const x = p[0]! * v[0]! + p[1]! * v[1]! + p[2]! * v[2]!;
    const y = p[3]! * v[0]! + p[4]! * v[1]! + p[5]! * v[2]!;
    const z = p[6]! * v[0]! + p[7]! * v[1]! + p[8]! * v[2]!;

    const topo = moonTopocentric(jd, site, lst);
    expect(Math.atan2(y, x)).toBeCloseTo(
      topo.raRad > Math.PI ? topo.raRad - 2 * Math.PI : topo.raRad,
      9,
    );
    expect(Math.asin(z)).toBeCloseTo(topo.decRad, 9);
  });

  it('differs from the J2000-naive vector by the precession angle', () => {
    // Guards against forgetting the frame conversion entirely: by 2026 that is ~0.36 deg,
    // a third of a cell, and would bias every alignment.
    const jd = julianDate(new Date('2026-08-15T22:00:00Z'));
    const site = { latRad: 40 * DEG, lonRad: -75 * DEG };
    const lst = lstRad(jd, site.lonRad);
    const p = precessionJ2000ToDate(mat3(), jd);
    const v = moonVectorJ2000(jd, site, lst, p, new Float64Array(3));

    const topo = moonTopocentric(jd, site, lst);
    const cd = Math.cos(topo.decRad);
    const naive = [cd * Math.cos(topo.raRad), cd * Math.sin(topo.raRad), Math.sin(topo.decRad)];
    const dot = v[0]! * naive[0]! + v[1]! * naive[1]! + v[2]! * naive[2]!;
    const sepDeg = Math.acos(Math.min(1, dot)) * RAD;
    expect(sepDeg).toBeGreaterThan(0.25);
    expect(sepDeg).toBeLessThan(0.45);
  });
});

describe('alt/az for tap-to-align', () => {
  it('puts the Moon above the horizon roughly half the time', () => {
    const site = { latRad: 35 * DEG, lonRad: 139 * DEG };
    let up = 0;
    const n = 500;
    for (let i = 0; i < n; i++) {
      const jd = 2460000.5 + i * 0.0611; // steps that avoid resonating with a lunar day
      if (moonAltAz(jd, site, lstRad(jd, site.lonRad)).altRad > 0) up++;
    }
    expect(up / n).toBeGreaterThan(0.35);
    expect(up / n).toBeLessThan(0.65);
  });

  it('returns azimuth in [0, 2pi) and altitude in [-pi/2, pi/2]', () => {
    const site = { latRad: -33.9 * DEG, lonRad: 151.2 * DEG };
    for (let i = 0; i < 200; i++) {
      const jd = 2460000.5 + i * 0.13;
      const { altRad, azRad } = moonAltAz(jd, site, lstRad(jd, site.lonRad));
      expect(azRad).toBeGreaterThanOrEqual(0);
      expect(azRad).toBeLessThan(Math.PI * 2 + 1e-12);
      expect(Math.abs(altRad)).toBeLessThanOrEqual(Math.PI / 2 + 1e-12);
    }
  });
});
