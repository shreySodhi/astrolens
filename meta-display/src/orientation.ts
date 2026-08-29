/**
 * Head orientation -> ENU->view rotation matrix.
 *
 * Sensor path: DeviceOrientationEvent's intrinsic Z-X'-Y'' angles with the world frame
 * East/North/Up — exactly the ENU frame the spatial engine uses, so the device rotation
 * matrix's columns ARE the device axes in ENU and the view matrix falls out directly:
 * the wearer looks along -z(device), so rows = (+x, +y, -z). No gimbal handling anywhere.
 *
 * Mock path (desktop browser / MRBD simulator, where no sensor events arrive): arrow keys
 * pan an az/alt gaze through the old engine's enuToView. Mock engages automatically when
 * the sensor stays silent for a second after start().
 *
 * Smoothing: quaternion nlerp toward the latest sensor sample with a fixed time constant.
 */

import { type Mat3, mat3 } from '@core/mat3.js';
import { enuToView } from '@core/frames.js';
import { DEG } from '@core/time.js';
import { SMOOTH_TAU_MS } from './config.js';

export type OrientationMode = 'pending' | 'sensor' | 'mock';

/**
 * Negates row 2 (the boresight row), in place.
 *
 * The view basis is left-handed by the engine's convention — x right, y up, z pointing INTO
 * the sky — so its determinant is -1 and it is NOT a proper rotation. Quaternions can only
 * represent proper rotations, so smoothing a view matrix through one silently corrupts it.
 * Flipping this row makes the matrix proper; flipping it back afterwards restores the view.
 */
function flipBoresight(m: Mat3): Mat3 {
  m[6] = -m[6];
  m[7] = -m[7];
  m[8] = -m[8];
  return m;
}

/** Row-major rotation matrix -> quaternion (w, x, y, z). Shepperd's method. */
function matToQuat(m: Mat3, q: Float64Array): void {
  const t = m[0] + m[4] + m[8];
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    q[0] = s / 4;
    q[1] = (m[7] - m[5]) / s;
    q[2] = (m[2] - m[6]) / s;
    q[3] = (m[3] - m[1]) / s;
  } else if (m[0] > m[4] && m[0] > m[8]) {
    const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2;
    q[0] = (m[7] - m[5]) / s;
    q[1] = s / 4;
    q[2] = (m[1] + m[3]) / s;
    q[3] = (m[2] + m[6]) / s;
  } else if (m[4] > m[8]) {
    const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2;
    q[0] = (m[2] - m[6]) / s;
    q[1] = (m[1] + m[3]) / s;
    q[2] = s / 4;
    q[3] = (m[5] + m[7]) / s;
  } else {
    const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2;
    q[0] = (m[3] - m[1]) / s;
    q[1] = (m[2] + m[6]) / s;
    q[2] = (m[5] + m[7]) / s;
    q[3] = s / 4;
  }
}

function quatToMat(q: Float64Array, m: Mat3): void {
  const w = q[0]!, x = q[1]!, y = q[2]!, z = q[3]!;
  const n = Math.hypot(w, x, y, z) || 1;
  const w2 = w / n, x2 = x / n, y2 = y / n, z2 = z / n;
  m[0] = 1 - 2 * (y2 * y2 + z2 * z2);
  m[1] = 2 * (x2 * y2 - w2 * z2);
  m[2] = 2 * (x2 * z2 + w2 * y2);
  m[3] = 2 * (x2 * y2 + w2 * z2);
  m[4] = 1 - 2 * (x2 * x2 + z2 * z2);
  m[5] = 2 * (y2 * z2 - w2 * x2);
  m[6] = 2 * (x2 * z2 - w2 * y2);
  m[7] = 2 * (y2 * z2 + w2 * x2);
  m[8] = 1 - 2 * (x2 * x2 + y2 * y2);
}

/**
 * W3C alpha/beta/gamma (degrees) -> ENU->view matrix.
 * Exported pure so tests can pin the frame conventions.
 */
export function anglesToView(alphaDeg: number, betaDeg: number, gammaDeg: number, out: Mat3): Mat3 {
  const x = betaDeg * DEG, y = gammaDeg * DEG, z = alphaDeg * DEG;
  const cX = Math.cos(x), sX = Math.sin(x);
  const cY = Math.cos(y), sY = Math.sin(y);
  const cZ = Math.cos(z), sZ = Math.sin(z);

  // Device -> earth (ENU) rotation, W3C intrinsic ZX'Y''; columns are device axes in ENU.
  const m11 = cZ * cY - sZ * sX * sY;
  const m12 = -cX * sZ;
  const m13 = cY * sZ * sX + cZ * sY;
  const m21 = cY * sZ + cZ * sX * sY;
  const m22 = cZ * cX;
  const m23 = sZ * sY - cZ * cY * sX;
  const m31 = -cX * sY;
  const m32 = sX;
  const m33 = cX * cY;

  // View rows: right = +x(device), up = +y(device), boresight = -z(device).
  out[0] = m11; out[1] = m21; out[2] = m31;
  out[3] = m12; out[4] = m22; out[5] = m32;
  out[6] = -m13; out[7] = -m23; out[8] = -m33;
  return out;
}

interface RequestPermissionCtor {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export class OrientationSource {
  /** Smoothed ENU -> head-view rotation. Read every frame after update(). */
  readonly view: Mat3 = mat3();
  mode: OrientationMode = 'pending';

  /** Mock gaze, also used as the pre-sensor default (north, 25 deg up). */
  private mockAz = 0;
  private mockAlt = 25 * DEG;

  private readonly targetQ = new Float64Array(4);
  private readonly q = new Float64Array(4);
  private readonly scratch: Mat3 = mat3();
  private hasCurrent = false;
  private hasTarget = false;
  private fallbackTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.applyMock();
  }

  /**
   * Requests sensor permission (must be called from a user-gesture handler) and subscribes.
   * Resolves once a decision is made; sensor silence auto-degrades to mock a second later.
   */
  async start(): Promise<void> {
    const ctor = DeviceOrientationEvent as unknown as RequestPermissionCtor;
    if (typeof ctor.requestPermission === 'function') {
      const answer = await ctor.requestPermission();
      if (answer !== 'granted') {
        this.mode = 'mock';
        return;
      }
    }

    const handler = (e: DeviceOrientationEvent): void => this.onSensor(e);
    // Prefer the compass-referenced stream; fall back to whatever the runtime provides.
    if ('ondeviceorientationabsolute' in window) {
      window.addEventListener('deviceorientationabsolute', handler as EventListener);
    }
    window.addEventListener('deviceorientation', handler);

    this.fallbackTimer = setTimeout(() => {
      if (this.mode === 'pending') this.mode = 'mock';
    }, 1000);
  }

  private onSensor(e: DeviceOrientationEvent): void {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    if (this.fallbackTimer !== undefined) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = undefined;
    }
    this.mode = 'sensor';
    anglesToView(e.alpha, e.beta, e.gamma, this.scratch);
    matToQuat(flipBoresight(this.scratch), this.targetQ);
    this.hasTarget = true;
  }

  /** Arrow-key panning for mock mode. Radians. */
  pan(dAz: number, dAlt: number): void {
    if (this.mode === 'sensor') return;
    this.mockAz = (this.mockAz + dAz) % (Math.PI * 2);
    const maxAlt = 89 * DEG;
    this.mockAlt = Math.max(-maxAlt, Math.min(maxAlt, this.mockAlt + dAlt));
    this.applyMock();
  }

  get mockGaze(): { azRad: number; altRad: number } {
    return { azRad: this.mockAz, altRad: this.mockAlt };
  }

  private applyMock(): void {
    enuToView(this.scratch, this.mockAz, this.mockAlt, 0);
    matToQuat(flipBoresight(this.scratch), this.targetQ);
    this.hasTarget = true;
  }

  /** Advances the smoothing filter and refreshes `view`. */
  update(dtMs: number): void {
    if (!this.hasTarget) return;
    const t = this.targetQ;
    const q = this.q;

    if (!this.hasCurrent) {
      q.set(t);
      this.hasCurrent = true;
    } else {
      // nlerp with double-cover handling; k -> 1 as dt grows.
      const k = 1 - Math.exp(-dtMs / SMOOTH_TAU_MS);
      const dot = q[0]! * t[0]! + q[1]! * t[1]! + q[2]! * t[2]! + q[3]! * t[3]!;
      const sign = dot < 0 ? -1 : 1;
      for (let i = 0; i < 4; i++) q[i] = q[i]! + (sign * t[i]! - q[i]!) * k;
      const n = Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!) || 1;
      for (let i = 0; i < 4; i++) q[i] = q[i]! / n;
    }
    // The quaternion carries the proper form; flip back to the view convention.
    quatToMat(q, this.view);
    flipBoresight(this.view);
  }
}
