import { describe, expect, it } from 'vitest';
import {
  SkyTransform,
  altAzOf,
  enuToView,
  equatorialToEnu,
  equatorialToVector,
  precessionJ2000ToDate,
} from '../src/frames.js';
import { mat3, multiply, transform } from '../src/mat3.js';
import { DEG, RAD, julianDate, lstRad } from '../src/time.js';

const v = () => new Float64Array(3);

/**
 * Alt/az obtained by running a star vector through the matrix chain, rather than through the
 * closed-form equations. Cross-checking the two independent paths is what proves the matrix.
 */
function altAzViaMatrix(raRad: number, decRad: number, lst: number, latRad: number) {
  const m = mat3();
  equatorialToEnu(m, lst, latRad);
  const s = equatorialToVector(raRad, decRad, v());
  const out = transform(v(), m, s[0], s[1], s[2]);
  const [east, north, up] = [out[0], out[1], out[2]];
  const altRad = Math.asin(Math.max(-1, Math.min(1, up)));
  let azRad = Math.atan2(east, north);
  if (azRad < 0) azRad += Math.PI * 2;
  return { altRad, azRad };
}

describe('equatorialToEnu — structural invariants', () => {
  it('at the north pole, altitude equals declination for every star', () => {
    const lat = 90 * DEG;
    for (const lst of [0, 1, 2.5, 4, 6]) {
      for (const decDeg of [-80, -30, 0, 15, 45, 89]) {
        const { altRad } = altAzViaMatrix(1.234, decDeg * DEG, lst, lat);
        expect(altRad * RAD).toBeCloseTo(decDeg, 9);
      }
    }
  });

  it('a star at (RA 0, Dec 0) seen from (lat 0, LST 0) sits at the zenith', () => {
    const m = mat3();
    equatorialToEnu(m, 0, 0);
    const out = transform(v(), m, 1, 0, 0);
    expect(out[0]).toBeCloseTo(0, 12); // East
    expect(out[1]).toBeCloseTo(0, 12); // North
    expect(out[2]).toBeCloseTo(1, 12); // Up
  });

  it('produces an orthonormal basis', () => {
    const m = mat3();
    equatorialToEnu(m, 2.1, 0.7);
    for (let r = 0; r < 3; r++) {
      let len = 0;
      for (let c = 0; c < 3; c++) len += m[r * 3 + c] ** 2;
      expect(len).toBeCloseTo(1, 12);
    }
    // Rows pairwise orthogonal.
    for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) {
      let d = 0;
      for (let c = 0; c < 3; c++) d += m[a * 3 + c] * m[b * 3 + c];
      expect(d).toBeCloseTo(0, 12);
    }
  });

  it('places a star on the meridian when its RA equals the LST', () => {
    const lat = 40 * DEG;
    const lst = 3.3;
    // Above the pole's altitude -> due south; north of the zenith -> due north.
    const south = altAzViaMatrix(lst, 10 * DEG, lst, lat);
    expect(south.azRad * RAD).toBeCloseTo(180, 6);
    const north = altAzViaMatrix(lst, 70 * DEG, lst, lat);
    expect(north.azRad * RAD).toBeCloseTo(0, 6);
  });

  it('agrees with the closed-form alt/az equations', () => {
    for (const lat of [-60, -23, 0, 35, 51.5, 78]) {
      for (const lst of [0, 1.7, 3.9, 5.5]) {
        for (const [ra, dec] of [[0.4, 0.9], [2.2, -0.5], [4.9, 0.1], [6.0, -1.2]]) {
          const a = altAzViaMatrix(ra, dec, lst, lat * DEG);
          const b = altAzOf(ra, dec, lst, lat * DEG);
          expect(a.altRad).toBeCloseTo(b.altRad, 10);
          expect(Math.cos(a.azRad)).toBeCloseTo(Math.cos(b.azRad), 10);
          expect(Math.sin(a.azRad)).toBeCloseTo(Math.sin(b.azRad), 10);
        }
      }
    }
  });
});

describe('Polaris', () => {
  it('sits at an altitude equal to the observer latitude, at any time', () => {
    // Polaris J2000: RA 02h 31m 49s, Dec +89 15' 51". It is ~0.74 deg off the pole.
    const ra = (2 + 31 / 60 + 49 / 3600) * 15 * DEG;
    const dec = (89 + 15 / 60 + 51 / 3600) * DEG;
    for (const lat of [10, 35, 51.5, 70]) {
      for (const lst of [0, 1.5, 3, 4.5, 6]) {
        const { altRad } = altAzViaMatrix(ra, dec, lst, lat * DEG);
        // Within the pole offset, and independent of the hour angle.
        expect(Math.abs(altRad * RAD - lat)).toBeLessThan(0.75);
      }
    }
  });
});

describe('enuToView', () => {
  it('maps the boresight to +z', () => {
    const m = mat3();
    for (const [az, alt] of [[0, 0], [1.2, 0.4], [4.0, -0.3], [3.1, 1.4]]) {
      enuToView(m, az, alt, 0);
      const fwd = [Math.cos(alt) * Math.sin(az), Math.cos(alt) * Math.cos(az), Math.sin(alt)];
      const out = transform(v(), m, fwd[0], fwd[1], fwd[2]);
      expect(out[0]).toBeCloseTo(0, 12);
      expect(out[1]).toBeCloseTo(0, 12);
      expect(out[2]).toBeCloseTo(1, 12);
    }
  });

  it('puts increasing azimuth to screen right', () => {
    const m = mat3();
    enuToView(m, 0, 0, 0); // facing North
    // A direction slightly east of North should land at positive x.
    const az = 5 * DEG;
    const out = transform(v(), m, Math.sin(az), Math.cos(az), 0);
    expect(out[0]).toBeGreaterThan(0);
  });

  it('puts increasing altitude to screen up', () => {
    const m = mat3();
    enuToView(m, 0, 0, 0);
    const alt = 5 * DEG;
    const out = transform(v(), m, 0, Math.cos(alt), Math.sin(alt));
    expect(out[1]).toBeGreaterThan(0);
  });

  it('rolls the field opposite to the head tilt', () => {
    const m = mat3();
    const roll = 30 * DEG;
    enuToView(m, 0, 0, roll);
    // A point directly above the boresight, tilted by +roll, moves toward -x on screen.
    const alt = 5 * DEG;
    const out = transform(v(), m, 0, Math.cos(alt), Math.sin(alt));
    expect(out[0]).toBeLessThan(0);
    expect(out[1]).toBeGreaterThan(0);
    // Roll is a rotation, so the angle off-boresight is unchanged.
    expect(Math.hypot(out[0], out[1])).toBeCloseTo(Math.sin(alt), 12);
  });

  it('is orthonormal under roll', () => {
    const m = mat3();
    enuToView(m, 2.4, 0.6, 0.9);
    for (let r = 0; r < 3; r++) {
      let len = 0;
      for (let c = 0; c < 3; c++) len += m[r * 3 + c] ** 2;
      expect(len).toBeCloseTo(1, 12);
    }
  });
});

describe('precessionJ2000ToDate', () => {
  it('is the identity at J2000.0', () => {
    const m = precessionJ2000ToDate(mat3(), 2_451_545.0);
    const eye = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    for (let i = 0; i < 9; i++) expect(m[i]).toBeCloseTo(eye[i], 12);
  });

  it('accumulates ~1.4 deg per century of general precession', () => {
    // General precession is ~50.29 arcsec/yr along the ecliptic; over 100 yr that is ~1.40 deg.
    const m = precessionJ2000ToDate(mat3(), 2_451_545.0 + 36_525);
    const s = equatorialToVector(0, 0, v());
    const out = transform(v(), m, s[0], s[1], s[2]);
    const movedDeg = Math.acos(Math.min(1, out[0])) * RAD;
    expect(movedDeg).toBeGreaterThan(1.2);
    expect(movedDeg).toBeLessThan(1.6);
  });

  it('shifts by a third of a cell or so by 2026 — worth correcting', () => {
    const jd = julianDate(new Date('2026-07-31T00:00:00Z'));
    const m = precessionJ2000ToDate(mat3(), jd);
    const s = equatorialToVector(1.0, 0.3, v());
    const out = transform(v(), m, s[0], s[1], s[2]);
    const movedDeg = Math.acos(Math.min(1, s[0] * out[0] + s[1] * out[1] + s[2] * out[2])) * RAD;
    expect(movedDeg).toBeGreaterThan(0.25);
    expect(movedDeg).toBeLessThan(0.45);
  });

  it('stays orthonormal', () => {
    const m = precessionJ2000ToDate(mat3(), 2_460_000.5);
    for (let r = 0; r < 3; r++) {
      let len = 0;
      for (let c = 0; c < 3; c++) len += m[r * 3 + c] ** 2;
      expect(len).toBeCloseTo(1, 12);
    }
  });
});

describe('SkyTransform', () => {
  it('equals the explicit product of its three factors', () => {
    const jd = 2_460_500.25;
    const observer = { latRad: 51.5 * DEG, lonRad: -0.12 * DEG };
    const gaze = { azRad: 1.1, altRad: 0.55, rollRad: 0.15 };
    const lst = lstRad(jd, observer.lonRad);

    const st = new SkyTransform();
    st.update(observer, gaze, lst, jd);

    const p = precessionJ2000ToDate(mat3(), jd);
    const e = equatorialToEnu(mat3(), lst, observer.latRad);
    const w = enuToView(mat3(), gaze.azRad, gaze.altRad, gaze.rollRad);
    const expected = mat3();
    multiply(expected, e, p);
    multiply(expected, w, expected);

    for (let i = 0; i < 9; i++) expect(st.matrix[i]).toBeCloseTo(expected[i], 12);
  });

  it('sends the gazed-at direction to the view axis', () => {
    const jd = 2_460_500.25;
    const observer = { latRad: 35 * DEG, lonRad: 139 * DEG };
    const lst = lstRad(jd, observer.lonRad);
    // Pick a star, find where it is, then look straight at it.
    const ra = 2.9, dec = 0.42;
    const { altRad, azRad } = altAzOf(ra, dec, lst, observer.latRad);

    const st = new SkyTransform();
    // altAzOf works in equatorial-of-date terms; feed the precessed vector to match.
    const p = precessionJ2000ToDate(mat3(), jd);
    const j2000 = equatorialToVector(ra, dec, v());
    const ofDate = transform(v(), p, j2000[0], j2000[1], j2000[2]);
    // Recover of-date RA/Dec so the gaze and the star use the same epoch.
    const raD = Math.atan2(ofDate[1], ofDate[0]);
    const decD = Math.asin(ofDate[2]);
    const aim = altAzOf(raD, decD, lst, observer.latRad);
    st.update(observer, { azRad: aim.azRad, altRad: aim.altRad, rollRad: 0 }, lst, jd);

    const out = transform(v(), st.matrix, j2000[0], j2000[1], j2000[2]);
    expect(out[2]).toBeCloseTo(1, 9);
    expect(Math.hypot(out[0], out[1])).toBeCloseTo(0, 8);
    // Guard against the aim being trivially wrong.
    expect(Number.isFinite(altRad) && Number.isFinite(azRad)).toBe(true);
  });

  it('allocates nothing across repeated updates', () => {
    const st = new SkyTransform();
    const observer = { latRad: 0.5, lonRad: 0.1 };
    const first = st.matrix;
    for (let i = 0; i < 50; i++) {
      st.update(observer, { azRad: i * 0.01, altRad: 0.3, rollRad: 0 }, i * 0.001, 2_460_000 + i);
    }
    expect(st.matrix).toBe(first);
  });
});
