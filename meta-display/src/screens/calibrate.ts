/**
 * Moon calibration.
 *
 * Two unknowns stand between the sensor and a correct display, and one gesture solves both:
 *
 *   1. The panel sits in the right lens, so its optical centre is not the head's forward axis.
 *   2. The runtime's reported heading may not be true-north referenced, and may not use the
 *      axis convention a phone would.
 *
 * Both are a single fixed rotation between "where we think we point" and "where we actually
 * point". The Moon is the ideal reference: its position is computed to arcseconds by the
 * engine's own ephemeris, it is unmistakable, and it is the only object bright enough to sight
 * before dark adaptation has set in.
 *
 * The wearer centres the real Moon in the reticle and confirms. At that instant the display
 * boresight IS the Moon's true direction, so the correction is whatever rotation carries the
 * Moon from where the uncorrected pipeline places it to the centre of the display.
 */

import { moonAltAz, moonPhase, moonVectorJ2000 } from '@core/moon.js';
import { RAD } from '@core/time.js';
import type { Pipeline } from '../pipeline.js';
import type { Projector, ProjectedPoint } from '../projector.js';
import type { TextStamper } from '../dither.js';
import { ink } from '../theme.js';
import { CENTER_X, CENTER_Y, VIEW } from '../config.js';

/**
 * Draws text with the sky punched out from behind it. The overlay lands on top of whatever
 * the star field already drew, and a constellation line running through the instructions is
 * exactly the wrong thing to be squinting at while sighting.
 */
function label(
  ctx: CanvasRenderingContext2D,
  stamper: TextStamper,
  text: string,
  px: number,
  color: string,
  x: number,
  y: number,
  center = true,
): void {
  const stamp = stamper.get(text, px, color);
  const left = center ? x - stamp.width / 2 : x;
  const top = y - stamp.baseline;
  ctx.clearRect(left - 6, top - 3, stamp.width + 12, stamp.height + 6);
  ctx.drawImage(stamp.canvas, Math.round(left), Math.round(top));
}

export interface MoonState {
  /** J2000 unit vector toward the Moon, topocentric. */
  vec: Float64Array;
  altDeg: number;
  azDeg: number;
  /** Illuminated fraction, 0 (new) to 1 (full). */
  illuminated: number;
  /** True when the Moon is above the horizon and bright enough to sight. */
  usable: boolean;
  reason: string;
}

/** A correction, in degrees, to hand to Pipeline.setBoresightOffset. */
export interface Correction {
  azDeg: number;
  altDeg: number;
}

export class MoonCalibration {
  private readonly vec = new Float64Array(3);
  private readonly point: ProjectedPoint = { x: 0, y: 0, ok: false };

  /** Where the Moon is, and whether it can be used right now. */
  state(pipeline: Pipeline, latRad: number, lonRad: number): MoonState {
    const site = { latRad, lonRad };
    const { altRad, azRad } = moonAltAz(pipeline.jd, site, pipeline.lst);
    const phase = moonPhase(pipeline.jd);
    moonVectorJ2000(pipeline.jd, site, pipeline.lst, pipeline.precess, this.vec);

    const altDeg = altRad * RAD;
    let usable = true;
    let reason = '';
    if (altDeg < 2) {
      usable = false;
      reason = altDeg < -5 ? 'The Moon is below the horizon.' : 'The Moon is too low to sight.';
    } else if (!phase.usableForAlignment) {
      // Near new, the disc is both a sliver and close to the Sun — not something to aim at.
      usable = false;
      reason = 'The Moon is too thin a crescent to aim at.';
    }

    return {
      vec: this.vec,
      altDeg,
      azDeg: azRad * RAD,
      illuminated: phase.illuminated,
      usable,
      reason,
    };
  }

  /**
   * Rotation carrying the Moon's current apparent position to the centre of the display.
   *
   * `pipeline` must be running with NO offset applied, so that what it reports is the raw
   * sensor-derived pointing. Yaw is removed first, then pitch, which is exactly the order
   * Pipeline.setBoresightOffset composes them in.
   */
  solve(pipeline: Pipeline, moonVec: Float64Array): Correction | null {
    const m = pipeline.total;
    const x = moonVec[0]!, y = moonVec[1]!, z = moonVec[2]!;
    const vx = m[0]! * x + m[1]! * y + m[2]! * z;
    const vy = m[3]! * x + m[4]! * y + m[5]! * z;
    const vz = m[6]! * x + m[7]! * y + m[8]! * z;
    // Behind the head: the wearer is not looking anywhere near the Moon.
    if (vz <= 0) return null;

    return {
      azDeg: Math.atan2(vx, vz) * RAD,
      altDeg: Math.atan2(vy, Math.hypot(vx, vz)) * RAD,
    };
  }

  /** How far the reticle currently is from the Moon, in degrees. */
  errorDeg(pipeline: Pipeline, moonVec: Float64Array): number {
    const m = pipeline.total;
    const x = moonVec[0]!, y = moonVec[1]!, z = moonVec[2]!;
    const vz = m[6]! * x + m[7]! * y + m[8]! * z;
    return Math.acos(Math.max(-1, Math.min(1, vz))) * RAD;
  }

  /**
   * Draws the Moon target and the instructions over the star field.
   * The marker shows where the app *believes* the Moon is, so the wearer can see the error
   * close up as they aim — and see it vanish once the correction is applied.
   */
  drawOverlay(
    ctx: CanvasRenderingContext2D,
    pipeline: Pipeline,
    projector: Projector,
    stamper: TextStamper,
    state: MoonState,
  ): void {
    if (!state.usable) {
      label(ctx, stamper, state.reason, 18, ink('label'), CENTER_X, 300);
      label(ctx, stamper, 'Calibration needs the Moon.', 16, ink('hud'), CENTER_X, 328);
      label(ctx, stamper, 'Enter · continue without it', 16, ink('hud'), CENTER_X, 356);
      return;
    }

    const found = projector.project(
      pipeline.total, pipeline.upJ2000, state.vec[0]!, state.vec[1]!, state.vec[2]!, this.point,
    );

    if (found.ok && found.x > -80 && found.x < VIEW.widthPx + 80 &&
        found.y > -80 && found.y < VIEW.heightPx + 80) {
      // Ring of dots around the predicted position, plus a short leader to the reticle.
      ctx.fillStyle = ink('lineFocus');
      const r = 16;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        ctx.fillRect(found.x + Math.cos(a) * r - 1, found.y + Math.sin(a) * r - 1, 2, 2);
      }
      label(ctx, stamper, 'Moon', 16, ink('lineFocus'), found.x + r + 6, found.y + 5, false);
    } else {
      // Off screen: point the way rather than leave the wearer hunting.
      const m = pipeline.total;
      const x = state.vec[0]!, y = state.vec[1]!, z = state.vec[2]!;
      const vx = m[0]! * x + m[1]! * y + m[2]! * z;
      const vy = m[3]! * x + m[4]! * y + m[5]! * z;
      const dir = Math.atan2(vy, vx);
      ctx.fillStyle = ink('lineFocus');
      for (let d = 40; d <= 120; d += 8) {
        ctx.fillRect(CENTER_X + Math.cos(dir) * d - 1.5, CENTER_Y - Math.sin(dir) * d - 1.5, 3, 3);
      }
      label(
        ctx, stamper,
        `Moon this way · ${state.azDeg.toFixed(0)}° az, ${state.altDeg.toFixed(0)}° up`,
        16, ink('hud'), CENTER_X, 92,
      );
    }

    const err = this.errorDeg(pipeline, state.vec);
    label(ctx, stamper, 'Centre the Moon in the ring', 20, ink('label'), CENTER_X, 502);
    label(ctx, stamper, `off by ${err.toFixed(0)}°`, 16, ink('hud'), CENTER_X, 530);
    label(ctx, stamper, 'Enter · calibrate     Esc · skip', 16, ink('hud'), CENTER_X, 558);
  }
}
