/**
 * Display, optics and rendering constants for Meta Ray-Ban Display.
 *
 * The Web App runtime gives us a fixed 600x600 CSS-pixel viewport rendered on an additive
 * waveguide in the RIGHT lens only: pure black emits nothing (fully transparent), so the
 * design is bright red on black — red both for night-vision preservation and because a
 * mostly-dark frame means less waveguide glow and lower power.
 */

export const VIEW = {
  widthPx: 600,
  heightPx: 600,
} as const;

const DEG = Math.PI / 180;

/**
 * Horizontal optical FOV of the waveguide. ~20 deg per Meta's published hardware specs;
 * PROVISIONAL until sighted against real stars — calibrate with the hidden offset screen.
 * The viewport is square, so vertical FOV equals horizontal.
 */
export const H_FOV_DEG = 20;

/** Half-width of the view frustum on the gnomonic tangent plane (square viewport). */
export const TAN_HALF = Math.tan((H_FOV_DEG * DEG) / 2);

/**
 * Minimum boresight component for a direction to possibly land in the frustum corner.
 * One comparison replaces any per-star trigonometry (same trick as the Even build).
 */
export const Z_CULL = 1 / Math.sqrt(1 + 2 * TAN_HALF * TAN_HALF);

export const PX_PER_DEG = VIEW.widthPx / H_FOV_DEG;

export const CENTER_X = VIEW.widthPx / 2;
export const CENTER_Y = VIEW.heightPx / 2;

/** Faintest star carried in the catalog (naked-eye limit under a dark sky). */
export const MAG_LIMIT = 5.5;

// Colours live in src/theme.ts, which owns the brightness setting and guarantees every ink
// is pure red-channel. Nothing here should hardcode a colour.

/** Star labels: tiny anchor dot under labeled stars only (no icons anywhere else). */
export const LABEL_ANCHOR_DOT = true;
export const LABEL_ANCHOR_RADIUS_PX = 1.5;
export const LABEL_FONT_PX = 18;
export const LABEL_MAX_ON_SCREEN = 8;

/** Orientation smoothing time constant (quaternion nlerp low-pass). */
export const SMOOTH_TAU_MS = 80;

/** Sky is culled this far below the geometric horizon (sin of about -1 deg: refraction slack). */
export const HORIZON_SIN_CUT = -0.017;

/**
 * Monocular boresight offset: the right-lens panel's optical center is not the head's
 * straight-ahead axis. Defaults are 0 and the real values come from the hidden calibration
 * screen (persisted in localStorage under this key).
 */
export const BORESIGHT_OFFSET_DEFAULT = { azDeg: 0, altDeg: 0 } as const;

export const LS_KEY_OFFSET = 'astrolens.boresightOffset';
export const LS_KEY_SKY_QUALITY = 'astrolens.skyQuality';
export const LS_KEY_LOCATION = 'astrolens.location';
export const LS_KEY_BRIGHTNESS = 'astrolens.brightness';

/** Fallback observer if geolocation never resolves and nothing is cached (Greenwich). */
export const DEFAULT_LOCATION = { latDeg: 51.478, lonDeg: 0 } as const;
