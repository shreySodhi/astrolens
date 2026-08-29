/**
 * The photon budget.
 *
 * Dark adaptation takes 20-30 minutes to build and seconds of bright light to destroy, so the
 * display is treated as a light source to be rationed rather than a screen to be filled.
 * Three rules follow:
 *
 * 1. RED ONLY, AND ONLY THE RED CHANNEL. Rod cells peak near 500 nm and fall off sharply past
 *    620 nm, which is what makes deep red safe — but that protection is lost as soon as green
 *    or blue is mixed in. Every colour here is `rgb(N, 0, 0)`: the panel's longest available
 *    wavelength, with brightness carried entirely by N. Never introduce a colour with a
 *    non-zero green or blue component anywhere in this app.
 *
 * 2. BRIGHTNESS IS A SETTING, AND IT STARTS AT THE MINIMUM. Even red light bleaches rhodopsin
 *    if it is bright enough.
 *
 * 3. LIGHT FEWER PIXELS. Dithering and dotted lines are not only a visual style — an unlit
 *    pixel emits nothing on an additive display, so a dotted line costs a fraction of a solid
 *    one and a halftoned image a fraction of a continuous one.
 */

import { LS_KEY_BRIGHTNESS } from './config.js';

/** Multipliers applied to every ink. Index 0 is the default: as dim as remains usable. */
export const BRIGHTNESS_LEVELS = [0.3, 0.5, 0.7, 1.0] as const;
export const BRIGHTNESS_LABELS = ['min', 'low', 'mid', 'full'] as const;

/**
 * Base red-channel value per role, before the brightness multiplier.
 * Relative values set the visual hierarchy; the multiplier sets the absolute output.
 */
const BASE = {
  line: 190,
  lineFocus: 255,
  label: 225,
  // Secondary readouts, but they still have to survive being multiplied by 0.3 at the
  // dimmest setting — anything lower disappears entirely rather than reading as subdued.
  hud: 150,
  reticle: 170,
  /** Opacity applied to plate artwork, the single largest light source in the app. */
  art: 255,
} as const;

export type InkRole = keyof typeof BASE;

function loadLevel(): number {
  try {
    const raw = localStorage.getItem(LS_KEY_BRIGHTNESS);
    if (raw !== null) {
      const i = Number(raw);
      if (Number.isInteger(i) && i >= 0 && i < BRIGHTNESS_LEVELS.length) return i;
    }
  } catch {
    // fall through to the dimmest setting
  }
  return 0;
}

let level = loadLevel();
let colors = compute();

function compute(): Record<InkRole, string> {
  const k = BRIGHTNESS_LEVELS[level]!;
  const out = {} as Record<InkRole, string>;
  for (const role of Object.keys(BASE) as InkRole[]) {
    out[role] = `rgb(${Math.round(BASE[role] * k)},0,0)`;
  }
  return out;
}

/** Current colour for a role. Cached, so this is safe to call inside the render loop. */
export function ink(role: InkRole): string {
  return colors[role]!;
}

export function brightnessLevel(): number {
  return level;
}

export function brightnessLabel(): string {
  return BRIGHTNESS_LABELS[level]!;
}

/** Artwork opacity — dimming toward a black (i.e. transparent) ground. */
export function artOpacity(): number {
  return BRIGHTNESS_LEVELS[level]!;
}

/** Clamps, persists, and republishes the palette. Returns true if the level actually moved. */
export function setBrightnessLevel(next: number): boolean {
  const clamped = Math.max(0, Math.min(BRIGHTNESS_LEVELS.length - 1, next));
  if (clamped === level) return false;
  level = clamped;
  colors = compute();
  applyCss();
  try {
    localStorage.setItem(LS_KEY_BRIGHTNESS, String(level));
  } catch {
    // preference simply won't persist
  }
  return true;
}

/** Pushes the palette into CSS custom properties for the DOM screens. */
export function applyCss(): void {
  const k = BRIGHTNESS_LEVELS[level]!;
  const red = (base: number, alpha?: number): string =>
    alpha === undefined
      ? `rgb(${Math.round(base * k)},0,0)`
      : `rgba(${Math.round(base * k)},0,0,${alpha})`;

  const root = document.documentElement.style;
  root.setProperty('--red', red(255));
  root.setProperty('--red-soft', red(220));
  root.setProperty('--red-dim', red(130));
  root.setProperty('--red-faint', red(190, 0.3));
  root.setProperty('--art-opacity', String(artOpacity()));
}
