import { describe, expect, it } from 'vitest';
import { DEG, RAD, gmstRad, julianDate, lstRad, norm2pi, normPi } from '../src/time.js';

describe('julianDate', () => {
  it('maps the Unix epoch to JD 2440587.5', () => {
    expect(julianDate(new Date('1970-01-01T00:00:00Z'))).toBe(2_440_587.5);
  });

  it('maps J2000.0 to JD 2451545.0', () => {
    // J2000.0 is 2000-01-01 at 12:00 TT; UTC differs by ~64 s, below our tolerance here.
    expect(julianDate(new Date('2000-01-01T12:00:00Z'))).toBe(2_451_545.0);
  });
});

describe('gmstRad', () => {
  it('gives ~18.697 h at J2000.0', () => {
    // The classic reference value: GMST at J2000.0 = 18h 41m 50.548s.
    const hours = (gmstRad(2_451_545.0) * RAD) / 15;
    expect(hours).toBeCloseTo(18.697_374_558, 6);
  });

  it('advances by a sidereal day, not a solar day', () => {
    const jd = 2_460_000.5;
    const a = gmstRad(jd);
    const b = gmstRad(jd + 1);
    // One solar day advances GMST by the extra ~0.9856 deg that makes stars rise 4 min earlier.
    const advanceDeg = ((normPi(b - a) * RAD) + 360) % 360;
    expect(advanceDeg).toBeCloseTo(0.985_647, 3);
  });
});

describe('lstRad', () => {
  it('shifts east-positive with longitude', () => {
    const jd = 2_460_000.5;
    const g = gmstRad(jd);
    expect(lstRad(jd, 0)).toBeCloseTo(g, 12);
    // +90 deg of longitude is +6 h of sidereal time.
    expect(lstRad(jd, 90 * DEG)).toBeCloseTo(norm2pi(g + Math.PI / 2), 12);
  });
});

describe('angle wrapping', () => {
  it('norm2pi lands in [0, 2pi)', () => {
    for (const a of [-7, -0.1, 0, 3, 6.28, 100]) {
      const r = norm2pi(a);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(Math.PI * 2);
    }
  });

  it('normPi lands in (-pi, pi]', () => {
    for (const a of [-7, -0.1, 0, 3, 6.28, 100]) {
      const r = normPi(a);
      expect(r).toBeGreaterThan(-Math.PI - 1e-12);
      expect(r).toBeLessThanOrEqual(Math.PI + 1e-12);
    }
  });
});
