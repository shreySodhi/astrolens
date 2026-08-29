/**
 * AstroLens entry point.
 *
 * State machine — every transition is reachable with the six keys the Neural Band produces
 * (arrows, Enter, Escape), because that is the entire input vocabulary of the device:
 *
 *   BOOT -> WELCOME -> SKY
 *                       |
 *                       \--- MENU     (Escape from the sky)
 *
 * Settings live behind Escape rather than in front of the sky. The canvas renders only in
 * SKY; the rest are DOM, and the animation loop pauses while they are up.
 */

import './styles.css';

import { loadCatalog3, type SkyCatalog } from './catalog3.js';
import { Pipeline } from './pipeline.js';
import { Projector } from './projector.js';
import { OrientationSource } from './orientation.js';
import { TextStamper } from './dither.js';
import {
  computeConditions, describeConditions, type SkyConditions, type SkyQuality,
} from './visibility.js';
import { fetchCloudCover } from './weather.js';
import { requestLocation, type ObserverLocation } from './geolocate.js';
import { SkyRenderer, buildLabelCandidates } from './screens/sky.js';
import { WelcomeScreen } from './screens/welcome.js';
import { MenuScreen } from './screens/menu.js';
import { applyCss, brightnessLabel, brightnessLevel, setBrightnessLevel } from './theme.js';
import {
  BORESIGHT_OFFSET_DEFAULT, H_FOV_DEG, LS_KEY_OFFSET, LS_KEY_SKY_QUALITY, VIEW,
} from './config.js';

const DEG = Math.PI / 180;
const PAN_RATE = 45 * DEG; // radians/second while an arrow is held in mock mode
const WEATHER_REFRESH_MS = 15 * 60 * 1000;
const CONDITIONS_REFRESH_MS = 10 * 1000;

type Screen = 'boot' | 'welcome' | 'sky' | 'menu' | 'error';

interface Offset {
  azDeg: number;
  altDeg: number;
}

function loadOffset(): Offset {
  try {
    const raw = localStorage.getItem(LS_KEY_OFFSET);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Offset>;
      if (typeof parsed.azDeg === 'number' && typeof parsed.altDeg === 'number') {
        return { azDeg: parsed.azDeg, altDeg: parsed.altDeg };
      }
    }
  } catch {
    // fall through to defaults
  }
  return { ...BORESIGHT_OFFSET_DEFAULT };
}

function loadQuality(): SkyQuality {
  try {
    const raw = localStorage.getItem(LS_KEY_SKY_QUALITY);
    if (raw === 'city' || raw === 'suburb' || raw === 'rural' || raw === 'dark') return raw;
  } catch {
    // fall through
  }
  return 'suburb';
}

class App {
  private screen: Screen = 'boot';
  private catalog!: SkyCatalog;

  private readonly ctx: CanvasRenderingContext2D;
  private readonly screenHost: HTMLElement;
  private readonly stamper = new TextStamper();
  private readonly orientation = new OrientationSource();
  private readonly pipeline = new Pipeline();
  private projector!: Projector;
  private sky!: SkyRenderer;
  private welcome!: WelcomeScreen;
  private menu!: MenuScreen;

  private quality: SkyQuality = loadQuality();
  private offset: Offset = loadOffset();
  private location: ObserverLocation = { latDeg: 0, lonDeg: 0, source: 'default' };
  private cloudFrac: number | null = null;
  private conditions!: SkyConditions;
  private lastWeatherMs = 0;
  private lastConditionsMs = 0;

  private focused = -1;
  private lastFrameMs = 0;
  private rafId = 0;
  private brightnessToastUntil = 0;
  private readonly held = new Set<string>();

  private adjustBrightness(dir: number): void {
    if (setBrightnessLevel(brightnessLevel() + dir)) {
      // Cached label bitmaps are keyed by colour, so drop them rather than keep two palettes.
      this.stamper.clear();
    }
    this.brightnessToastUntil = performance.now() + 1600;
  }

  constructor(canvas: HTMLCanvasElement, screenHost: HTMLElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2d canvas context unavailable');
    this.ctx = ctx;
    this.screenHost = screenHost;

    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.held.delete(e.key));
    this.enableDragLook(canvas);
  }

  async boot(): Promise<void> {
    applyCss();
    this.showMessage('AstroLens', 'loading sky…');
    try {
      this.catalog = await loadCatalog3('sky-v3.bin');
    } catch (err) {
      this.showError(`Could not load the star catalog.\n${String(err)}`);
      return;
    }

    this.projector = new Projector(this.catalog);
    this.sky = new SkyRenderer(
      this.ctx, this.catalog, this.projector, this.stamper, buildLabelCandidates(this.catalog),
    );
    this.pipeline.setBoresightOffset(this.offset.azDeg, this.offset.altDeg);

    this.welcome = new WelcomeScreen(() => void this.beginSky());
    this.menu = new MenuScreen(this.quality, {
      onResume: () => this.setScreen('sky', null),
      onQualityChange: (q) => {
        this.quality = q;
        this.refreshConditions(true);
        this.menu.setConditions(describeConditions(this.conditions));
        try {
          localStorage.setItem(LS_KEY_SKY_QUALITY, q);
        } catch {
          // preference simply won't persist
        }
      },
      onBrightnessChange: () => this.stamper.clear(),
    });

    this.location = requestLocation((loc) => {
      this.location = loc;
      this.menu.setStatus(this.locationStatus());
      this.refreshConditions(true);
      void this.refreshWeather(true);
    });

    this.refreshConditions(true);
    void this.refreshWeather(true);
    this.setScreen('welcome', this.welcome.element);
    this.welcome.activate();
  }

  private locationStatus(): string {
    const { latDeg, lonDeg, source } = this.location;
    const label = source === 'gps' ? 'located' : source === 'cache' ? 'last known' : 'default';
    return `${label} ${latDeg.toFixed(2)}°, ${lonDeg.toFixed(2)}°`;
  }

  // ---- screens ----

  private setScreen(screen: Screen, node: HTMLElement | null): void {
    this.screen = screen;
    this.screenHost.replaceChildren(...(node ? [node] : []));
    const wantsLoop = screen === 'sky';
    if (wantsLoop && this.rafId === 0) {
      this.lastFrameMs = performance.now();
      this.rafId = requestAnimationFrame((t) => this.frame(t));
    } else if (!wantsLoop && this.rafId !== 0) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
      this.ctx.clearRect(0, 0, VIEW.widthPx, VIEW.heightPx);
    }
  }

  private goMenu(): void {
    this.refreshConditions(true);
    this.setScreen('menu', this.menu.element);
    this.menu.setStatus(this.locationStatus());
    this.menu.setConditions(describeConditions(this.conditions));
    this.menu.activate();
  }

  private async beginSky(): Promise<void> {
    await this.orientation.start();
    this.setScreen('sky', null);
  }

  private showMessage(title: string, body: string): void {
    const el = document.createElement('div');
    el.className = 'screen';
    el.innerHTML = `<h1>${title}</h1><div class="tagline"></div>`;
    el.querySelector('.tagline')!.textContent = body;
    this.setScreen('boot', el);
  }

  private showError(text: string): void {
    const el = document.createElement('div');
    el.className = 'screen';
    const p = document.createElement('div');
    p.className = 'error-text';
    p.textContent = text;
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = 'Enter · retry';
    el.append(p, hint);
    this.setScreen('error', el);
  }

  // ---- input ----

  private onKeyDown(e: KeyboardEvent): void {
    const key = e.key;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape'].includes(key)) {
      e.preventDefault();
    }
    this.held.add(key);

    switch (this.screen) {
      case 'welcome':
        this.welcome.handleKey(key);
        return;

      case 'menu':
        this.menu.handleKey(key);
        return;

      case 'sky':
        if (key === 'Escape') this.goMenu();
        else if (this.orientation.mode === 'sensor' && (key === 'ArrowUp' || key === 'ArrowDown')) {
          // On the glasses the head aims the view, so the arrows are free — and brightness is
          // the one setting worth changing without leaving the sky.
          this.adjustBrightness(key === 'ArrowUp' ? 1 : -1);
        }
        return;

      case 'error':
        if (key === 'Enter') location.reload();
        return;

      default:
        return;
    }
  }

  // ---- frame ----

  /**
   * Sky conditions move on the scale of minutes, and evaluating them runs the full lunar
   * series — so this is throttled rather than run per frame. `force` re-runs it immediately
   * when an input changes (location fix, weather, sky-quality choice).
   */
  private refreshConditions(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastConditionsMs < CONDITIONS_REFRESH_MS) return;
    this.lastConditionsMs = now;

    const latRad = this.location.latDeg * DEG;
    const lonRad = this.location.lonDeg * DEG;
    // Pipeline holds jd/lst from the last update; seed them on the very first call.
    if (!Number.isFinite(this.pipeline.jd)) {
      this.pipeline.update(this.orientation.view, latRad, lonRad, now);
    }
    this.conditions = computeConditions(
      this.pipeline.jd, this.pipeline.lst, latRad, lonRad, this.quality, this.cloudFrac,
    );
  }

  private async refreshWeather(force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - this.lastWeatherMs < WEATHER_REFRESH_MS) return;
    this.lastWeatherMs = now;
    const before = this.cloudFrac;
    this.cloudFrac = await fetchCloudCover(this.location.latDeg, this.location.lonDeg);
    if (this.cloudFrac !== before) this.refreshConditions(true);
  }

  private frame(tMs: number): void {
    this.rafId = requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(100, tMs - this.lastFrameMs);
    this.lastFrameMs = tMs;

    // Mock mode (desktop / simulator): held arrows pan the gaze.
    if (this.orientation.mode !== 'sensor' && this.screen === 'sky') {
      const step = (dt / 1000) * PAN_RATE;
      let dAz = 0, dAlt = 0;
      if (this.held.has('ArrowLeft')) dAz -= step;
      if (this.held.has('ArrowRight')) dAz += step;
      if (this.held.has('ArrowUp')) dAlt += step;
      if (this.held.has('ArrowDown')) dAlt -= step;
      if (dAz !== 0 || dAlt !== 0) this.orientation.pan(dAz, dAlt);
    }

    this.orientation.update(dt);
    const latRad = this.location.latDeg * DEG;
    const lonRad = this.location.lonDeg * DEG;
    this.pipeline.update(this.orientation.view, latRad, lonRad, Date.now());
    this.refreshConditions();
    void this.refreshWeather();

    this.projector.projectVertices(this.pipeline.total, this.pipeline.upJ2000);
    this.focused = this.projector.updateFocus();
    this.sky.render({
      view: this.orientation.view,
      total: this.pipeline.total,
      up: this.pipeline.upJ2000,
      conditions: this.conditions,
      focused: this.focused,
      banner: tMs < this.brightnessToastUntil ? `brightness · ${brightnessLabel()}` : '',
    });
  }

  /**
   * Free look for the browser simulation: drag the sky the way you would drag a map.
   * One pixel of drag moves the view by one pixel's worth of field, so it feels like
   * grabbing the sky rather than driving a camera. Ignored once a real sensor is live.
   */
  private enableDragLook(canvas: HTMLCanvasElement): void {
    const DEG_PER_PX = H_FOV_DEG / VIEW.widthPx;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    canvas.addEventListener('pointerdown', (e) => {
      if (this.orientation.mode === 'sensor') return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      // Drag right -> the sky slides right -> you have turned left, so azimuth decreases.
      // Drag down -> higher sky comes into view -> altitude increases.
      this.orientation.pan(-dx * DEG_PER_PX * DEG, dy * DEG_PER_PX * DEG);
    });
    const stop = (e: PointerEvent): void => {
      dragging = false;
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
  }
}

const canvas = document.querySelector<HTMLCanvasElement>('#sky');
const host = document.querySelector<HTMLElement>('#screen');
if (!canvas || !host) throw new Error('app scaffolding missing from index.html');
void new App(canvas, host).boot();
