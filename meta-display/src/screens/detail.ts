/**
 * Constellation detail: mythology text + the constellation's Urania's Mirror plate,
 * loaded over WiFi only when opened. When no plate exists (far-southern moderns), the
 * constellation's own wireframe is rendered to a card — artwork that always exists.
 * Arrow keys drive a manual scroll (the runtime has no native scrolling).
 */

import type { ConstellationInfo, SkyCatalog } from '@core/catalog3.js';
import type { LoreEntry } from '../lore.js';
import { stampDottedSegment } from '../dither.js';
import { ink } from '../theme.js';
import { DOT_RADIUS_PX, DOT_SPACING_PX, VIEW } from '../config.js';

const SCROLL_STEP = 70;

export class DetailScreen {
  readonly element: HTMLDivElement;
  private readonly scrollEl: HTMLDivElement;
  private readonly thumb: HTMLDivElement;
  private offset = 0;

  constructor(private readonly cat: SkyCatalog) {
    this.element = document.createElement('div');
    this.element.className = 'detail';
    this.scrollEl = document.createElement('div');
    this.scrollEl.className = 'detail-scroll';
    this.thumb = document.createElement('div');
    this.thumb.className = 'scrollbar';
    this.element.append(this.scrollEl, this.thumb);

    const hint = document.createElement('div');
    hint.className = 'back-hint';
    hint.textContent = '▲▼ scroll · Esc back';
    this.element.append(hint);
  }

  open(index: number, lore: LoreEntry | undefined): void {
    const info = this.cat.constellations[index]!;
    this.offset = 0;
    this.scrollEl.innerHTML = '';

    const title = document.createElement('h2');
    title.textContent = info.name;
    const genitive = document.createElement('div');
    genitive.className = 'genitive';
    genitive.textContent = `${info.genitive} · ${info.abbr}`;
    this.scrollEl.append(title, genitive);

    let attribution = 'wireframe from the AstroLens catalog';
    if (lore?.plate) {
      const img = document.createElement('img');
      img.className = 'art';
      img.alt = `${info.name} — Urania's Mirror plate`;
      img.src = `plates/${lore.plate}`;
      img.addEventListener('error', () => {
        img.replaceWith(this.wireframeCard(info));
      });
      this.scrollEl.append(img);
      attribution = "Urania's Mirror, 1824 — public domain";
    } else {
      this.scrollEl.append(this.wireframeCard(info));
    }

    const loreEl = document.createElement('div');
    loreEl.className = 'lore';
    loreEl.textContent = lore?.lore ?? 'No lore recorded for this constellation yet.';
    const attr = document.createElement('div');
    attr.className = 'attribution';
    attr.textContent = attribution;
    this.scrollEl.append(loreEl, attr);

    this.applyScroll();
  }

  scroll(dir: 1 | -1): void {
    const max = Math.max(0, this.scrollEl.scrollHeight - VIEW.heightPx + 40);
    this.offset = Math.max(0, Math.min(max, this.offset + dir * SCROLL_STEP));
    this.applyScroll();
  }

  private applyScroll(): void {
    this.scrollEl.style.transform = `translateY(${-this.offset}px)`;
    // Thumb geometry mirrors a native scrollbar's.
    const content = this.scrollEl.scrollHeight;
    if (content <= VIEW.heightPx) {
      this.thumb.style.display = 'none';
      return;
    }
    this.thumb.style.display = 'block';
    const frac = VIEW.heightPx / content;
    const travel = VIEW.heightPx * (1 - frac);
    const max = content - VIEW.heightPx + 40;
    this.thumb.style.height = `${Math.round(frac * VIEW.heightPx)}px`;
    this.thumb.style.top = `${Math.round((this.offset / max) * travel)}px`;
  }

  /** Dotted-wireframe stand-in artwork, gnomonic about the constellation's centroid. */
  private wireframeCard(info: ConstellationInfo): HTMLCanvasElement {
    const cat = this.cat;
    const w = 520, h = 340, pad = 36;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.className = 'art';
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    // Local tangent basis at the centroid, oriented with the celestial pole up.
    const [fx, fy, fz] = info.centroid;
    let rx = fy, ry = -fx, rz = 0; // fwd x pole
    let rn = Math.hypot(rx, ry, rz);
    if (rn < 1e-6) {
      // Centroid sits on the pole (Octans), where "toward the pole" has no direction.
      // Any perpendicular will do; the figure just has no canonical up.
      rx = 1; ry = 0; rz = 0;
      rn = 1;
    }
    rx /= rn; ry /= rn; rz /= rn;
    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;

    // Project every vertex of this constellation onto the tangent plane.
    const end = info.segStart + info.segCount;
    const seen = new Map<number, [number, number]>();
    let minU = Infinity, maxU = -Infinity, minW = Infinity, maxW = -Infinity;
    for (let s = info.segStart; s < end; s++) {
      for (const vi of [cat.segA[s]!, cat.segB[s]!]) {
        if (seen.has(vi)) continue;
        const x = cat.vx[vi]!, y = cat.vy[vi]!, z = cat.vz[vi]!;
        const d = x * fx + y * fy + z * fz;
        const u = (x * rx + y * ry + z * rz) / d;
        const v = (x * ux + y * uy + z * uz) / d;
        seen.set(vi, [u, v]);
        if (u < minU) minU = u;
        if (u > maxU) maxU = u;
        if (v < minW) minW = v;
        if (v > maxW) maxW = v;
      }
    }

    const spanU = Math.max(maxU - minU, 1e-6);
    const spanW = Math.max(maxW - minW, 1e-6);
    const scale = Math.min((w - pad * 2) / spanU, (h - pad * 2) / spanW);
    const cx = (minU + maxU) / 2;
    const cy = (minW + maxW) / 2;

    ctx.fillStyle = ink('line');
    for (let s = info.segStart; s < end; s++) {
      const a = seen.get(cat.segA[s]!)!;
      const b = seen.get(cat.segB[s]!)!;
      stampDottedSegment(
        ctx,
        w / 2 + (a[0] - cx) * scale, h / 2 - (a[1] - cy) * scale,
        w / 2 + (b[0] - cx) * scale, h / 2 - (b[1] - cy) * scale,
        DOT_SPACING_PX, DOT_RADIUS_PX,
      );
    }
    return canvas;
  }
}
