/**
 * End-to-end check of the display pipeline against the engine's closed-form alt/az.
 *
 * The invariant that matters on hardware: if you point your head exactly at a star, that star
 * lands in the middle of the display. Everything else (precession, sidereal time, the ENU
 * basis, the gnomonic divide) has to be right for this to hold.
 */

import { describe, expect, it } from 'vitest';
import { mat3, type Mat3 } from '@core/mat3.js';
import { altAzOf, enuToView, equatorialToVector, precessionJ2000ToDate } from '@core/frames.js';
import { julianDate, lstRad, DEG } from '@core/time.js';

import { Pipeline } from '../src/pipeline.js';
import {
  CENTER_X, CENTER_Y, DIAGONAL_FOV_DEG, H_FOV_DEG, PX_PER_DEG, TAN_HALF, VIEW, Z_CULL,
} from '../src/config.js';

const SITE = { latDeg: 37.77, lonDeg: -122.42 }; // San Francisco
const WHEN = Date.UTC(2026, 2, 15, 6, 30, 0); // 2026-03-15 06:30 UTC
const SCALE = CENTER_X / TAN_HALF;

/** Pixels from center for a given angular offset, under the gnomonic (tangent) projection. */
function gnomonicPx(deg: number): number {
  return Math.tan(deg * DEG) * SCALE;
}

function project(p: Pipeline, x: number, y: number, z: number): { px: number; py: number; vz: number } {
  const m = p.total;
  const vz = m[6]! * x + m[7]! * y + m[8]! * z;
  const vx = m[0]! * x + m[1]! * y + m[2]! * z;
  const vy = m[3]! * x + m[4]! * y + m[5]! * z;
  return { px: CENTER_X + (vx / vz) * SCALE, py: CENTER_Y - (vy / vz) * SCALE, vz };
}

/** Precesses a J2000 vector to the mean equinox of date. */
function toDate(v: Float64Array, jd: number): Float64Array {
  const p = precessionJ2000ToDate(mat3(), jd);
  const out = new Float64Array(3);
  out[0] = p[0]! * v[0]! + p[1]! * v[1]! + p[2]! * v[2]!;
  out[1] = p[3]! * v[0]! + p[4]! * v[1]! + p[5]! * v[2]!;
  out[2] = p[6]! * v[0]! + p[7]! * v[1]! + p[8]! * v[2]!;
  return out;
}

/** Alt/az of a J2000 position at the test site, precession included. */
function altAzJ2000(v: Float64Array, jd: number, lst: number): { altRad: number; azRad: number } {
  const d = toDate(v, jd);
  return altAzOf(Math.atan2(d[1]!, d[0]!), Math.asin(d[2]!), lst, SITE.latDeg * DEG);
}

function lookAt(v: Float64Array, jd: number, lst: number, dAltDeg = 0): Mat3 {
  const { altRad, azRad } = altAzJ2000(v, jd, lst);
  return enuToView(mat3(), azRad, altRad + dAltDeg * DEG, 0);
}

describe('Pipeline', () => {
  const jd = julianDate(new Date(WHEN));
  const lst = lstRad(jd, SITE.lonDeg * DEG);
  const latRad = SITE.latDeg * DEG;
  const lonRad = SITE.lonDeg * DEG;

  // Vega, J2000.
  const vega = equatorialToVector(
    (18 + 36 / 60 + 56.3 / 3600) * 15 * DEG,
    (38 + 47 / 60 + 1 / 3600) * DEG,
    new Float64Array(3),
  );

  it('puts the star you are aiming at in the center of the display', () => {
    const p = new Pipeline();
    p.update(lookAt(vega, jd, lst), latRad, lonRad, WHEN);

    expect(p.jd).toBeCloseTo(jd, 9);
    expect(p.lst).toBeCloseTo(lst, 9);

    const { px, py, vz } = project(p, vega[0]!, vega[1]!, vega[2]!);
    expect(vz).toBeGreaterThan(0.999);
    expect(px).toBeCloseTo(CENTER_X, 3);
    expect(py).toBeCloseTo(CENTER_Y, 3);
  });

  it('projects gnomonically: looking 3 degrees low lifts the star 3 degrees up the display', () => {
    const p = new Pipeline();
    p.update(lookAt(vega, jd, lst, -3), latRad, lonRad, WHEN);

    const { px, py } = project(p, vega[0]!, vega[1]!, vega[2]!);
    expect(px).toBeCloseTo(CENTER_X, 3);
    expect(CENTER_Y - py).toBeCloseTo(gnomonicPx(3), 3);

    // tan(x) > x, so the offset exceeds the scale at the optical axis...
    expect(CENTER_Y - py).toBeGreaterThan(3 * SCALE * DEG);
    // ...while still falling short of the whole-field average, which the wider edges inflate.
    expect(CENTER_Y - py).toBeLessThan(3 * PX_PER_DEG);
  });

  it('reports ENU up in J2000, matching the local zenith', () => {
    const p = new Pipeline();
    p.update(lookAt(vega, jd, lst), latRad, lonRad, WHEN);
    expect(Math.hypot(p.upJ2000[0]!, p.upJ2000[1]!, p.upJ2000[2]!)).toBeCloseTo(1, 12);

    // The zenith of date sits at RA = LST, Dec = latitude.
    const zenith = equatorialToVector(lst, latRad, new Float64Array(3));
    const upOfDate = toDate(p.upJ2000, p.jd);
    for (let i = 0; i < 3; i++) expect(upOfDate[i]!).toBeCloseTo(zenith[i]!, 9);

    // Dotting up with a star's J2000 vector recovers its altitude — that single dot product
    // is the whole horizon test, so it has to agree with the closed-form solution exactly.
    const dot = p.upJ2000[0]! * vega[0]! + p.upJ2000[1]! * vega[1]! + p.upJ2000[2]! * vega[2]!;
    expect(Math.asin(dot) / DEG).toBeCloseTo(altAzJ2000(vega, jd, lst).altRad / DEG, 6);

    // The zenith direction itself must come back as altitude 90.
    const zenithJ2000 = new Float64Array(3);
    const pm = precessionJ2000ToDate(mat3(), jd);
    for (let i = 0; i < 3; i++) {
      zenithJ2000[i] = pm[i]! * zenith[0]! + pm[3 + i]! * zenith[1]! + pm[6 + i]! * zenith[2]!;
    }
    const zdot =
      p.upJ2000[0]! * zenithJ2000[0]! +
      p.upJ2000[1]! * zenithJ2000[1]! +
      p.upJ2000[2]! * zenithJ2000[2]!;
    expect(zdot).toBeCloseTo(1, 9);
  });

  it('applies the monocular boresight offset as a pure view-space rotation', () => {
    const view = lookAt(vega, jd, lst);

    const plain = new Pipeline();
    plain.update(view, latRad, lonRad, WHEN);

    const shifted = new Pipeline();
    shifted.setBoresightOffset(2, 1); // display sits 2 deg right of, 1 deg above head-forward
    shifted.update(view, latRad, lonRad, WHEN);

    expect(project(plain, vega[0]!, vega[1]!, vega[2]!).px).toBeCloseTo(CENTER_X, 3);

    // A star dead ahead of the head renders left of and below the display center.
    const b = project(shifted, vega[0]!, vega[1]!, vega[2]!);
    expect(CENTER_X - b.px).toBeCloseTo(gnomonicPx(2), 0);
    expect(b.py - CENTER_Y).toBeCloseTo(gnomonicPx(1), 6);

    // Rotation only: rows stay orthonormal.
    const m = shifted.total;
    for (let r = 0; r < 3; r++) {
      expect(Math.hypot(m[r * 3]!, m[r * 3 + 1]!, m[r * 3 + 2]!)).toBeCloseTo(1, 12);
    }
  });

  it('rolls the field about the boresight without moving what is centred', () => {
    // A mounting-frame mismatch on the glasses would show up as a rotated sky, and roll is
    // the only axis that can correct it — az/alt cannot express a rotation about the view.
    const view = lookAt(vega, jd, lst);

    const rolled = new Pipeline();
    rolled.setBoresightOffset(0, 0, 90);
    rolled.update(view, latRad, lonRad, WHEN);

    // The star being aimed at is on the axis, so roll must leave it dead centre.
    const centre = project(rolled, vega[0]!, vega[1]!, vega[2]!);
    expect(centre.px).toBeCloseTo(CENTER_X, 6);
    expect(centre.py).toBeCloseTo(CENTER_Y, 6);

    // A star 3 degrees above centre should swing to 3 degrees beside it under 90 of roll.
    const plain = new Pipeline();
    plain.update(view, latRad, lonRad, WHEN);
    const above = lookAt(vega, jd, lst, -3); // aim low so Vega sits high in frame
    const p1 = new Pipeline();
    p1.update(above, latRad, lonRad, WHEN);
    const p2 = new Pipeline();
    p2.setBoresightOffset(0, 0, 90);
    p2.update(above, latRad, lonRad, WHEN);

    const a = project(p1, vega[0]!, vega[1]!, vega[2]!);
    const b = project(p2, vega[0]!, vega[1]!, vega[2]!);
    const rA = Math.hypot(a.px - CENTER_X, a.py - CENTER_Y);
    const rB = Math.hypot(b.px - CENTER_X, b.py - CENTER_Y);
    expect(rB).toBeCloseTo(rA, 6); // distance from centre preserved
    expect(a.py).toBeLessThan(CENTER_Y); // was above centre
    expect(b.py).toBeCloseTo(CENTER_Y, 6); // now level with it
    expect(Math.abs(b.px - CENTER_X)).toBeCloseTo(rA, 6);

    // Rotation only.
    const m = p2.total;
    for (let r = 0; r < 3; r++) {
      expect(Math.hypot(m[r * 3]!, m[r * 3 + 1]!, m[r * 3 + 2]!)).toBeCloseTo(1, 12);
    }
  });

  it('tracks the sky as time passes', () => {
    const view = lookAt(vega, jd, lst);

    const now = new Pipeline();
    now.update(view, latRad, lonRad, WHEN);
    const later = new Pipeline();
    later.update(view, latRad, lonRad, WHEN + 10 * 60 * 1000);

    const a = project(now, vega[0]!, vega[1]!, vega[2]!);
    const b = project(later, vega[0]!, vega[1]!, vega[2]!);
    // Ten minutes is 2.5 degrees of sky rotation: the star must visibly leave the center.
    expect(Math.hypot(b.px - a.px, b.py - a.py)).toBeGreaterThan(PX_PER_DEG);
  });
});

describe('display geometry', () => {
  it('derives the horizontal field from the diagonal, matching Meta\'s published 42 PPD', () => {
    // Meta quotes 600x600, "20 degrees" and 42 pixels per degree. Those three only agree if
    // the 20 is diagonal. Reading it as horizontal gives 600/20 = 30 PPD and inflates the
    // projection scale by sqrt(2) — every constellation drawn 41% too small.
    expect(DIAGONAL_FOV_DEG).toBe(20);
    expect(H_FOV_DEG).toBeCloseTo(14.21, 1);
    expect(PX_PER_DEG).toBeCloseTo(42.2, 1);

    // Reading it as horizontal would have produced this instead — the error being guarded.
    expect(VIEW.widthPx / DIAGONAL_FOV_DEG).toBeCloseTo(30, 1);
  });

  it('puts the panel corner exactly on the quoted diagonal', () => {
    // The corner of a square frustum sits at half the diagonal field from the boresight.
    const cornerRad = Math.atan(Math.hypot(TAN_HALF, TAN_HALF));
    expect((cornerRad / DEG) * 2).toBeCloseTo(DIAGONAL_FOV_DEG, 9);

    // Z_CULL is the boresight component at that corner: a star below it cannot be on screen.
    expect(Z_CULL).toBeCloseTo(Math.cos(cornerRad), 12);
  });
});

describe('label widths', () => {
  // Measured in the app's own font at its own sizes; see tools/screenshot.mjs for the harness.
  // Recorded here because the display is 600px wide and these are the numbers that decide
  // whether a label is affordable.
  const WIDTHS_PX = {
    'Betelgeuse (star, 18px)': 87,
    'Orion (constellation, 24px)': 60,
    'Ori (abbreviation, 24px)': 32,
    'Camelopardalis (constellation, 24px)': 163,
    'Cam (abbreviation, 24px)': 32,
  };

  it('keeps every label inside the display, abbreviation or not', () => {
    for (const [what, px] of Object.entries(WIDTHS_PX)) {
      expect(px, what).toBeLessThan(VIEW.widthPx);
    }
  });

  it('is why constellations are abbreviated and star names are not', () => {
    // The longest constellation name eats over a quarter of the width; its abbreviation is a
    // fifth of that, and every IAU abbreviation is exactly three characters.
    expect(WIDTHS_PX['Camelopardalis (constellation, 24px)'] / VIEW.widthPx).toBeGreaterThan(0.25);
    expect(WIDTHS_PX['Cam (abbreviation, 24px)'] / VIEW.widthPx).toBeLessThan(0.06);

    // A star name is a third the width of the worst constellation name, and has no standard
    // short form to fall back on — the IAU three-letter codes name constellations, not stars.
    expect(WIDTHS_PX['Betelgeuse (star, 18px)']).toBeLessThan(
      WIDTHS_PX['Camelopardalis (constellation, 24px)'] / 1.8,
    );
  });

  it('covers less sky than it would have under the mistaken 20 degree field', () => {
    // A label is a fixed pixel width, so higher magnification means it obscures less sky and
    // overlaps fewer stars. Correcting the field made labelling easier, not harder.
    const skyDegNow = WIDTHS_PX['Betelgeuse (star, 18px)'] / PX_PER_DEG;
    const skyDegIfHorizontal = WIDTHS_PX['Betelgeuse (star, 18px)'] / (VIEW.widthPx / DIAGONAL_FOV_DEG);
    expect(skyDegNow).toBeLessThan(skyDegIfHorizontal);
    expect(skyDegNow).toBeCloseTo(2.06, 1);
  });
});
