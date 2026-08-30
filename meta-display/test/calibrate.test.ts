/**
 * Moon calibration solves the one thing the app cannot know in advance: the fixed rotation
 * between where the sensor says the head points and where the display actually looks. If this
 * is wrong, every constellation is drawn in the wrong place — so the round trip is pinned
 * here rather than left to be discovered on a cold hillside.
 */

import { describe, expect, it } from 'vitest';
import { mat3 } from '@core/mat3.js';
import { enuToView } from '@core/frames.js';
import { moonAltAz } from '@core/moon.js';
import { julianDate, lstRad, DEG } from '@core/time.js';

import { Pipeline } from '../src/pipeline.js';
import { MoonCalibration } from '../src/screens/calibrate.js';
import { CENTER_X, CENTER_Y, TAN_HALF } from '../src/config.js';

const SITE = { latDeg: 37.77, lonDeg: -122.42 };
const latRad = SITE.latDeg * DEG;
const lonRad = SITE.lonDeg * DEG;
/** 2026-01-26 21:00 local: a half Moon well up in the west. */
const WHEN = Date.UTC(2026, 0, 26, 5, 0, 0);
const SCALE = CENTER_X / TAN_HALF;

function project(p: Pipeline, v: Float64Array): { px: number; py: number; vz: number } {
  const m = p.total;
  const x = v[0]!, y = v[1]!, z = v[2]!;
  const vz = m[6]! * x + m[7]! * y + m[8]! * z;
  const vx = m[0]! * x + m[1]! * y + m[2]! * z;
  const vy = m[3]! * x + m[4]! * y + m[5]! * z;
  return { px: CENTER_X + (vx / vz) * SCALE, py: CENTER_Y - (vy / vz) * SCALE, vz };
}

/** A view matrix aimed at the Moon, optionally mis-aimed by a fixed error. */
function aimNearMoon(dAzDeg: number, dAltDeg: number) {
  const jd = julianDate(new Date(WHEN));
  const lst = lstRad(jd, lonRad);
  const { altRad, azRad } = moonAltAz(jd, { latRad, lonRad }, lst);
  return enuToView(mat3(), azRad + dAzDeg * DEG, altRad + dAltDeg * DEG, 0);
}

describe('MoonCalibration', () => {
  it('reports the Moon as usable when it is up and well lit', () => {
    const cal = new MoonCalibration();
    const p = new Pipeline();
    p.update(aimNearMoon(0, 0), latRad, lonRad, WHEN);

    const state = cal.state(p, latRad, lonRad);
    expect(state.usable).toBe(true);
    expect(state.altDeg).toBeGreaterThan(20);
    expect(state.illuminated).toBeGreaterThan(0.3);
    expect(Math.hypot(state.vec[0]!, state.vec[1]!, state.vec[2]!)).toBeCloseTo(1, 9);
  });

  it('refuses to calibrate when the Moon is below the horizon', () => {
    const cal = new MoonCalibration();
    const p = new Pipeline();
    // Twelve hours later the Moon has set for this observer.
    p.update(aimNearMoon(0, 0), latRad, lonRad, WHEN + 12 * 3600 * 1000);

    const state = cal.state(p, latRad, lonRad);
    expect(state.usable).toBe(false);
    expect(state.reason).toMatch(/horizon|low/);
  });

  it('solves the correction that brings the Moon to the centre of the display', () => {
    const cal = new MoonCalibration();
    const view = aimNearMoon(0, 0);

    // The wearer has the real Moon centred, but the uncorrected pipeline believes the head
    // is pointing 6 degrees right and 4 degrees high of where it is.
    const wrong = new Pipeline();
    wrong.setBoresightOffset(6, 4);
    wrong.update(view, latRad, lonRad, WHEN);

    const state = cal.state(wrong, latRad, lonRad);
    const before = project(wrong, state.vec);
    expect(Math.hypot(before.px - CENTER_X, before.py - CENTER_Y)).toBeGreaterThan(50);

    // Calibration runs with the correction zeroed, which is what solve() measures against.
    const raw = new Pipeline();
    raw.update(view, latRad, lonRad, WHEN);
    const fix = cal.solve(raw, state.vec);
    expect(fix).not.toBeNull();

    raw.setBoresightOffset(fix!.azDeg, fix!.altDeg);
    raw.update(view, latRad, lonRad, WHEN);
    const after = project(raw, state.vec);
    expect(after.px).toBeCloseTo(CENTER_X, 6);
    expect(after.py).toBeCloseTo(CENTER_Y, 6);
  });

  it('recovers an arbitrary mis-aim, not just a lucky one', () => {
    const cal = new MoonCalibration();
    for (const [dAz, dAlt] of [[3, 0], [-7, 2], [0, -5], [11, 9], [-2, -8]]) {
      // The head is off the Moon by this much; that is exactly the error to be recovered.
      const view = aimNearMoon(dAz!, dAlt!);
      const p = new Pipeline();
      p.update(view, latRad, lonRad, WHEN);

      const state = cal.state(p, latRad, lonRad);
      const fix = cal.solve(p, state.vec);
      expect(fix, `${dAz},${dAlt}`).not.toBeNull();

      p.setBoresightOffset(fix!.azDeg, fix!.altDeg);
      p.update(view, latRad, lonRad, WHEN);
      const after = project(p, state.vec);
      expect(after.px, `${dAz},${dAlt} px`).toBeCloseTo(CENTER_X, 5);
      expect(after.py, `${dAz},${dAlt} py`).toBeCloseTo(CENTER_Y, 5);
    }
  });

  it('declines to solve when the Moon is behind the head', () => {
    const cal = new MoonCalibration();
    const p = new Pipeline();
    p.update(aimNearMoon(180, 0), latRad, lonRad, WHEN);
    const state = cal.state(p, latRad, lonRad);
    expect(cal.solve(p, state.vec)).toBeNull();
  });

  it('measures the aiming error in degrees', () => {
    const cal = new MoonCalibration();
    const p = new Pipeline();
    p.update(aimNearMoon(0, 0), latRad, lonRad, WHEN);
    const state = cal.state(p, latRad, lonRad);
    expect(cal.errorDeg(p, state.vec)).toBeCloseTo(0, 4);

    const off = new Pipeline();
    off.update(aimNearMoon(0, 5), latRad, lonRad, WHEN);
    expect(cal.errorDeg(off, cal.state(off, latRad, lonRad).vec)).toBeCloseTo(5, 3);
  });
});
