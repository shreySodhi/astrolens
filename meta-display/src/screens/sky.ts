/**
 * The sky view: dotted constellation wireframes + star names for stars the eye can actually
 * see tonight. No star icons — a name (with a tiny anchor dot) IS the star's presence.
 * There is no reticle. It is a sighting aid for calibration, and once the display knows
 * where it points a permanent crosshair is just lit pixels marking a spot nothing is at.
 */

import type { Mat3 } from '@core/mat3.js';
import { RAD } from '@core/time.js';
import type { SkyCatalog } from '@core/catalog3.js';
import type { Projector, ProjectedPoint } from '../projector.js';
import { stampDottedSegment, TextStamper, type TextStamp } from '../dither.js';
import type { SkyConditions } from '../visibility.js';
import { ink } from '../theme.js';
import {
  CENTER_X, CENTER_Y, DOT_RADIUS_FOCUS_PX, DOT_RADIUS_PX,
  DOT_SPACING_FOCUS_PX, DOT_SPACING_PX, LABEL_ANCHOR_DOT, LABEL_ANCHOR_RADIUS_PX,
  LABEL_FONT_PX, LABEL_MAX_ON_SCREEN, VIEW,
} from '../config.js';

export interface LabelCandidate {
  star: number;
  name: string;
  mag: number;
}

/** Named stars, brightest first, so the label loop can stop at the limiting magnitude. */
export function buildLabelCandidates(cat: SkyCatalog): LabelCandidate[] {
  return cat.names
    .map((n) => ({ star: n.star, name: n.name, mag: cat.mag[n.star]! }))
    .sort((a, b) => a.mag - b.mag);
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A piece of laid-out UI text: where it goes, and the space it claims. */
interface ChromeItem {
  stamp: TextStamp;
  x: number;
  y: number;
  box: Box;
}

/** Breathing room around chrome text, both for the clear-behind and for label avoidance. */
const PAD = 4;

function overlaps(a: Box, boxes: Box[]): boolean {
  for (const b of boxes) {
    if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) return true;
  }
  return false;
}

export interface SkyFrameInput {
  view: Mat3;
  total: Mat3;
  up: Float64Array;
  conditions: SkyConditions;
  focused: number;
  /** Extra line under the HUD, e.g. calibration instructions. Empty for none. */
  banner: string;
  /** Star names are clutter during a sighting task, and light that buys nothing. */
  showLabels?: boolean;
}

export class SkyRenderer {
  private readonly point: ProjectedPoint = { x: 0, y: 0, ok: false };
  private readonly labelBoxes: Box[] = [];

  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly cat: SkyCatalog,
    private readonly projector: Projector,
    private readonly stamper: TextStamper,
    private readonly labels: LabelCandidate[],
  ) {}

  /** Expects the caller to have run `projector.projectVertices` (focus selection needs it first). */
  render(frame: SkyFrameInput): void {
    const { ctx, cat, projector } = this;
    ctx.clearRect(0, 0, VIEW.widthPx, VIEW.heightPx);

    // Wireframes: dotted, focused constellation denser and brighter.
    for (let c = 0; c < cat.constellations.length; c++) {
      const info = cat.constellations[c]!;
      const focused = c === frame.focused;
      ctx.fillStyle = focused ? ink('lineFocus') : ink('line');
      ctx.globalAlpha = focused ? 1 : 0.8;
      const spacing = focused ? DOT_SPACING_FOCUS_PX : DOT_SPACING_PX;
      const radius = focused ? DOT_RADIUS_FOCUS_PX : DOT_RADIUS_PX;
      const end = info.segStart + info.segCount;
      for (let s = info.segStart; s < end; s++) {
        if (!projector.segmentDrawable(s)) continue;
        const a = cat.segA[s]!, b = cat.segB[s]!;
        stampDottedSegment(
          ctx,
          projector.vertexX[a]!, projector.vertexY[a]!,
          projector.vertexX[b]!, projector.vertexY[b]!,
          spacing, radius,
        );
      }
    }
    ctx.globalAlpha = 1;

    // Chrome is laid out first so star labels can treat it as occupied space, then drawn
    // last so it sits on top.
    const chrome = this.layoutChrome(frame);
    if (frame.showLabels !== false) this.drawLabels(frame, chrome.map((c) => c.box));
    this.drawChrome(chrome);

    projector.endFrame();
  }

  private drawLabels(frame: SkyFrameInput, reserved: Box[]): void {
    const { ctx, projector, stamper } = this;
    const limit = frame.conditions.limitingMag;
    const boxes = this.labelBoxes;
    boxes.length = 0;
    boxes.push(...reserved);
    let placed = 0;

    for (const cand of this.labels) {
      if (cand.mag > limit) break; // sorted brightest-first
      if (placed >= LABEL_MAX_ON_SCREEN) break;
      if (!projector.projectStar(frame.total, frame.up, cand.star, this.point)) continue;

      const px = this.point.x;
      const py = this.point.y;
      // Fade labels toward the edge of the view so the boresight area reads first.
      const edge = Math.hypot(px - CENTER_X, py - CENTER_Y) / CENTER_X;
      const alpha = edge < 0.6 ? 1 : Math.max(0.35, 1 - (edge - 0.6) * 1.6);

      const stamp = stamper.get(cand.name, LABEL_FONT_PX, ink('label'));
      const box: Box = { x: px + 6, y: py - stamp.height / 2, w: stamp.width, h: stamp.height };
      // Flip to the left of the star rather than run off the edge.
      if (box.x + box.w > VIEW.widthPx - PAD) box.x = px - 6 - stamp.width;
      if (box.x < PAD) continue; // no room on either side
      if (overlaps(box, boxes)) continue;
      boxes.push(box);
      placed++;

      if (LABEL_ANCHOR_DOT) {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = ink('label');
        const r = LABEL_ANCHOR_RADIUS_PX;
        ctx.fillRect(px - r, py - r, r * 2, r * 2);
        ctx.globalAlpha = 1;
      }
      // Clear the wireframe from behind the name, same as for chrome: a constellation line
      // running through the lettering makes it much harder to read at a glance.
      ctx.clearRect(box.x - 2, box.y - 1, box.w + 4, box.h + 2);
      ctx.globalAlpha = alpha;
      ctx.drawImage(stamp.canvas, Math.round(box.x), Math.round(box.y));
      ctx.globalAlpha = 1;
    }
  }

  /** Positions every piece of chrome and returns it with the box each one occupies. */
  private layoutChrome(frame: SkyFrameInput): ChromeItem[] {
    const { cat, stamper } = this;
    const items: ChromeItem[] = [];

    const add = (
      text: string, px: number, color: string, x: number, y: number, center: boolean,
    ): void => {
      const stamp = stamper.get(text, px, color);
      const left = center ? x - stamp.width / 2 : x;
      items.push({
        stamp,
        x: Math.round(left),
        y: Math.round(y - stamp.baseline),
        box: { x: left - PAD, y: y - stamp.baseline - PAD, w: stamp.width + PAD * 2, h: stamp.height + PAD * 2 },
      });
    };

    // HUD: pointing direction from the head boresight (row 2 of the view matrix, in ENU).
    const east = frame.view[6], north = frame.view[7], upc = frame.view[8];
    let az = Math.atan2(east, north) * RAD;
    if (az < 0) az += 360;
    const alt = Math.asin(Math.max(-1, Math.min(1, upc))) * RAD;
    const compass = COMPASS[Math.round(az / 22.5) % 16]!;

    // Publish the pointing so it can be read back without OCR'ing the canvas — used by
    // tools/track-check.mjs and handy when debugging the sensor frame on the glasses.
    (window as unknown as {
      __astroPointing?: { az: number; alt: number; focused: string | null };
    }).__astroPointing = {
      az,
      alt,
      focused: frame.focused >= 0 ? cat.constellations[frame.focused]!.abbr : null,
    };

    add(`${compass} ${az.toFixed(0)}°`, 16, ink('hud'), 12, 24, false);

    const altText = `${alt >= 0 ? '+' : ''}${alt.toFixed(0)}°`;
    add(altText, 16, ink('hud'), VIEW.widthPx - 12 - stamper.get(altText, 16, ink('hud')).width, 24, false);

    if (frame.conditions.overcast) {
      add('overcast — few stars visible', 16, ink('hud'), CENTER_X, 24, true);
    }
    if (frame.banner.length > 0) {
      add(frame.banner, 16, ink('hud'), CENTER_X, 52, true);
    }

    // Focus plate: the constellation under the boresight, named by its IAU three-letter
    // abbreviation, the same way the G2 build names it.
    //
    // Constellation names are the one label on this display with a standard short form, and
    // they are also the widest: "Camelopardalis" runs 163px, over a quarter of the screen,
    // against 32px for "Cam". Star names have no equivalent — the IAU three-letter codes name
    // constellations, not stars — so those stay written out in full, which is just as well,
    // since naming the star is the whole point of the display. The full constellation name and
    // its genitive are one Enter away in the lore view.
    if (frame.focused >= 0) {
      add(cat.constellations[frame.focused]!.abbr, 24, ink('lineFocus'), CENTER_X, 556, true);
      add('Enter · lore', 16, ink('hud'), CENTER_X, 582, true);
    } else if (frame.conditions.sunAltRad * RAD > 0) {
      add('daylight — stars hidden', 16, ink('hud'), CENTER_X, 582, true);
    }

    return items;
  }

  private drawChrome(items: ChromeItem[]): void {
    const { ctx } = this;
    for (const item of items) {
      // Punch the wireframe out from behind the text. On an additive display a cleared
      // region is simply transparent, so this reads as a gap in the figure, not a black box.
      ctx.clearRect(item.box.x, item.box.y, item.box.w, item.box.h);
      ctx.drawImage(item.stamp.canvas, item.x, item.y);
    }
  }
}
