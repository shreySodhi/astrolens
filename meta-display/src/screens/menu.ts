/**
 * Settings menu, reached with Escape from the sky.
 *
 * Holds the two settings that change what the display emits, plus a way back into Moon
 * calibration. Pure DOM — the canvas stays black underneath.
 */

import { SKY_QUALITIES, type SkyQuality } from '../visibility.js';
import { BRIGHTNESS_LEVELS, brightnessLabel, brightnessLevel, setBrightnessLevel } from '../theme.js';

export interface MenuCallbacks {
  onResume: () => void;
  onRecalibrate: () => void;
  onQualityChange: (q: SkyQuality) => void;
  onBrightnessChange: () => void;
}

/** A row the user can step through with left/right. */
interface Selector {
  el: HTMLButtonElement;
  value: HTMLSpanElement;
  cycle: (dir: number) => void;
}

export class MenuScreen {
  readonly element: HTMLDivElement;
  private readonly statusEl: HTMLDivElement;
  private readonly conditionsEl: HTMLDivElement;
  private readonly rows: HTMLButtonElement[];
  private readonly selectors = new Map<HTMLButtonElement, Selector>();
  private focusIndex = 2; // Back to sky
  private qualityIndex: number;

  constructor(initialQuality: SkyQuality, cb: MenuCallbacks) {
    this.qualityIndex = Math.max(0, SKY_QUALITIES.findIndex((q) => q.id === initialQuality));

    this.element = document.createElement('div');
    this.element.className = 'screen';
    this.element.innerHTML = `
      <h1>Settings</h1>
      <button class="focusable" id="menu-brightness">
        <span class="selector-arrows">◄</span>
        <span class="selector-value"></span>
        <span class="selector-arrows">►</span>
      </button>
      <button class="focusable" id="menu-quality">
        <span class="selector-arrows">◄</span>
        <span class="selector-value"></span>
        <span class="selector-arrows">►</span>
      </button>
      <button class="focusable" id="menu-resume">Back to sky</button>
      <button class="focusable subtle" id="menu-recalibrate">Recalibrate on the Moon</button>
      <div class="status-line" id="menu-status"></div>
      <div class="status-line" id="menu-conditions"></div>
    `;

    this.statusEl = this.element.querySelector('#menu-status')!;
    this.conditionsEl = this.element.querySelector('#menu-conditions')!;
    const brightness = this.element.querySelector<HTMLButtonElement>('#menu-brightness')!;
    const quality = this.element.querySelector<HTMLButtonElement>('#menu-quality')!;
    const resume = this.element.querySelector<HTMLButtonElement>('#menu-resume')!;
    const recalibrate = this.element.querySelector<HTMLButtonElement>('#menu-recalibrate')!;
    this.rows = [brightness, quality, resume, recalibrate];

    this.registerSelector(brightness, (dir) => {
      setBrightnessLevel(brightnessLevel() + dir);
      this.render();
      cb.onBrightnessChange();
    });
    this.registerSelector(quality, (dir) => {
      this.qualityIndex =
        (this.qualityIndex + dir + SKY_QUALITIES.length) % SKY_QUALITIES.length;
      this.render();
      cb.onQualityChange(this.quality);
    });

    resume.addEventListener('click', () => cb.onResume());
    recalibrate.addEventListener('click', () => cb.onRecalibrate());
    this.render();
  }

  private registerSelector(el: HTMLButtonElement, cycle: (dir: number) => void): void {
    const value = el.querySelector<HTMLSpanElement>('.selector-value')!;
    this.selectors.set(el, { el, value, cycle });
    // Clicking anywhere on the row steps forward; the arrows are the keyboard affordance.
    el.addEventListener('click', () => cycle(1));
  }

  get quality(): SkyQuality {
    return SKY_QUALITIES[this.qualityIndex]!.id;
  }

  setStatus(text: string): void {
    this.statusEl.textContent = text;
  }

  /** What tonight actually offers — cloud, moon, and the resulting naked-eye limit. */
  setConditions(text: string): void {
    this.conditionsEl.textContent = text;
  }

  /** Called when the screen becomes visible. */
  activate(): void {
    this.focusIndex = 2;
    this.rows[this.focusIndex]!.focus();
    this.render();
  }

  /** Returns true when the key was consumed. */
  handleKey(key: string): boolean {
    const current = this.rows[this.focusIndex]!;
    switch (key) {
      case 'ArrowDown':
        this.focusIndex = (this.focusIndex + 1) % this.rows.length;
        this.rows[this.focusIndex]!.focus();
        return true;
      case 'ArrowUp':
        this.focusIndex = (this.focusIndex + this.rows.length - 1) % this.rows.length;
        this.rows[this.focusIndex]!.focus();
        return true;
      case 'ArrowRight':
      case 'ArrowLeft': {
        const sel = this.selectors.get(current);
        if (!sel) return false;
        sel.cycle(key === 'ArrowRight' ? 1 : -1);
        return true;
      }
      case 'Enter':
        current.click();
        return true;
      default:
        return false;
    }
  }

  private render(): void {
    const brightness = this.selectors.get(this.rows[0]!)!;
    const quality = this.selectors.get(this.rows[1]!)!;
    const step = brightnessLevel() + 1;
    brightness.value.textContent =
      `brightness: ${brightnessLabel()} (${step}/${BRIGHTNESS_LEVELS.length})`;
    quality.value.textContent = `sky: ${SKY_QUALITIES[this.qualityIndex]!.label}`;
  }
}
