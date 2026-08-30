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
 * Optical field of the waveguide, quoted by Meta as 20 degrees — **diagonal**, not horizontal.
 *
 * The distinction is worth 41% of the projection scale, so it is derived rather than assumed.
 * Meta publishes three figures: 600x600 pixels, 20 degrees, and 42 pixels per degree. Those
 * only reconcile if the 20 is diagonal: 600 / 20 would be 30 PPD, but a square panel with a
 * 20 degree diagonal has a horizontal field of 14.2 degrees, and 600 / 14.2 = 42.2 PPD, which
 * is the published number. PX_PER_DEG below is checked against it in the tests.
 */
export const DIAGONAL_FOV_DEG = 20;

/**
 * Half-width of the view frustum on the gnomonic tangent plane.
 *
 * For a square panel the half-diagonal extent is the half-width times sqrt(2), so the width
 * follows from the diagonal by dividing it out on the tangent plane — not by scaling the
 * angle, which is only equivalent for small fields.
 */
export const TAN_HALF = Math.tan((DIAGONAL_FOV_DEG * DEG) / 2) / Math.SQRT2;

/** Horizontal (and, the panel being square, vertical) field: ~14.2 degrees. */
export const H_FOV_DEG = (2 * Math.atan(TAN_HALF)) / DEG;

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

/**
 * Dotted-wireframe geometry (see src/dither.ts).
 *
 * Spacing is a light-budget decision as much as a stylistic one: at 6px a segment lights
 * roughly a sixth of the pixels a solid stroke would, and the figure still reads because the
 * eye completes the line.
 */
export const DOT_SPACING_PX = 7;
export const DOT_SPACING_FOCUS_PX = 5;
export const DOT_RADIUS_PX = 1;
export const DOT_RADIUS_FOCUS_PX = 1.4;

/**
 * Nothing is ever drawn for a star itself — not an icon, not a dot. The real star is right
 * there through the glass; the display's job is only to name it. Drawing a marker would put
 * a second, slightly-misaligned "star" beside the real one, which is worse than useless.
 */
export const LABEL_ANCHOR_DOT = false;
export const LABEL_ANCHOR_RADIUS_PX = 1.5;
export const LABEL_FONT_PX = 18;
export const LABEL_MAX_ON_SCREEN = 8;

/** Focused-constellation selection. */
export const FOCUS_MAX_DEG = 14;
export const FOCUS_HYSTERESIS_DEG = 2;

/** Orientation smoothing time constant (quaternion nlerp low-pass). */
export const SMOOTH_TAU_MS = 80;

/** Sky is culled this far below the geometric horizon (sin of about -1 deg: refraction slack). */
export const HORIZON_SIN_CUT = -0.017;

/**
 * Monocular boresight offset: the right-lens panel's optical center is not the head's
 * straight-ahead axis. Defaults are 0 and the real values come from the hidden calibration
 * screen (persisted in localStorage under this key).
 */
export const BORESIGHT_OFFSET_DEFAULT = { azDeg: 0, altDeg: 0, rollDeg: 0 } as const;

/**
 * If the sky comes up ROTATED on the glasses, the runtime is reporting orientation in a
 * different axis convention than a phone does. That is a fixed rotation, so correcting it is
 * a one-line change here — set the roll (degrees, usually a multiple of 90) and rebuild.
 * A rotated sky is the failure this covers; a merely off-centre one is the align screen's job.
 *
 * Untested on hardware: the whole sensor path has only been driven with synthetic events.
 */
export const MOUNT_ROLL_DEG = 0;
export const LS_KEY_OFFSET = 'astrolens.boresightOffset';
export const LS_KEY_SKY_QUALITY = 'astrolens.skyQuality';
export const LS_KEY_LOCATION = 'astrolens.location';
export const LS_KEY_BRIGHTNESS = 'astrolens.brightness';

/** Fallback observer if geolocation never resolves and nothing is cached (Greenwich). */
export const DEFAULT_LOCATION = { latDeg: 51.478, lonDeg: 0 } as const;
