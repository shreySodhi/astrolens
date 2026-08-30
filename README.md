# AstroLens

**Point your head at the sky; the constellations draw themselves.**

Two smart-glasses stargazing guides built on one shared astronomy engine — hand-rolled from
Meeus and the IAU standards, with no runtime dependencies.

<p align="center">
  <img src="docs/img/sky-orion.png" width="620" alt="Orion drawn as a dotted wireframe with star names on a black field">
</p>

| Package | Target | What it does |
| --- | --- | --- |
| **`meta-display/`** | Meta Ray-Ban Display | Web App running on the glasses. Dotted vector wireframes, dithered red-on-black, Moon calibration, mythology and 1824 engravings. |
| **`even-g2/`** | Even Realities G2 | Renders the sky as a 28×10 Unicode character grid, pushed over BLE as a ~270-byte string. |
| **`core/`** | — | The shared engine: time and sidereal angle, reference frames, precession, the lunar ephemeris. |

**Contents** · [How it works](#how-it-works) · [Meta Ray-Ban Display](#meta-ray-ban-display) ·
[Even Realities G2](#even-realities-g2) · [Data](#data) · [Running it](#running-it) ·
[Testing](#testing) · [Configuration](#configuration)

---

## How it works

The two products could hardly be more different at the surface. One draws Unicode characters into
a 280-cell grid and ships them over Bluetooth; the other renders dotted vector wireframes to a
600×600 canvas on the glasses themselves. But *where a star is* does not depend on either, so
that lives in `core/` and is written once.

### One matrix per frame

A star's equatorial position never changes, so its unit vector is computed once at catalog-build
time rather than per frame. Each frame then composes a single 3×3 matrix:

```
total = R_view · M_enu(lst, lat) · P_precess(jd)
```

Every star after that costs **one mat-vec and one divide** — no per-star trigonometry, ever. The
trick is in `equatorialToEnu`: substituting the hour angle `H = LST − RA` into the standard
alt/az equations and collecting terms in the star's Cartesian components eliminates the per-star
trig entirely.

Two invariants pin the derivation down, and both are asserted in the tests: at latitude 90° the
"up" row reduces to `sin(dec)`, so altitude equals declination at the pole; and at latitude 0
with `LST = 0`, the star at (RA 0, Dec 0) maps to the zenith.

Precession is applied because it is not negligible — about 0.36° by 2026, a third of a character
cell on the G2 — and it folds into the same matrix product for free. It is recomputed only when
the epoch moves by more than a day, since it drifts ~0.014 arcsec/hour.

### What is shared, and what is not

| `core/` module | Contents |
| --- | --- |
| `mat3.ts` | Row-major 3×3 over `Float64Array`, allocation-free — every op writes into a caller-supplied output |
| `time.ts` | Julian Date, GMST (IAU 1982), Local Sidereal Time |
| `frames.ts` | Equatorial→ENU, ENU→view, IAU-1976 precession, `SkyTransform`, closed-form `altAzOf` |
| `moon.ts` | Truncated ELP-2000/82 lunar ephemeris, topocentric parallax, phase |
| `catalog3.ts` | Binary catalogue codec: positions, constellation ranges, star names |
| `constellation-names.ts` | The 88 IAU abbreviations, names and Latin genitives |

Anything that knows about a *display* is not shared. Projection differs fundamentally — character
cells versus sub-pixel canvas coordinates — so each product owns its own projector, and `core/`
imports from neither. Both products resolve the engine by name (`@core/frames.js`) rather than by
reaching into each other's source.

### The Moon, twice over

`core/moon.ts` is topocentric throughout, and that is not a detail. **The Moon is close enough
that where you stand changes where it appears** — geocentric and topocentric directions differ by
up to 1.01°, measured. Worse, the offset varies with hour angle rather than being constant, so it
cannot be calibrated away as a fixed bias; it would drift through the night. `parallaxOffset()`
exposes the correction so it can be asserted on rather than trusted.

Both products lean on this, for different reasons: the G2 build to align on the Moon when it has
no compass, the Meta build to calibrate the display and to work out how much moonlight is washing
out the sky.

---

## Meta Ray-Ban Display

A standalone Web App. It runs *on* the glasses — the runtime loads it from an HTTPS URL and every
calculation happens on-device in JavaScript. The paired phone contributes only a GPS fix.

Meta's native Wearables Device Access Toolkit does not expose the IMU. The Web App runtime does,
via `DeviceOrientationEvent` — a compass-referenced, sensor-fused orientation, which is the single
input this entire product is built around.

Six keys are the entire input vocabulary: the Neural Band and temple captouch produce arrows,
Enter and Escape, and nothing else. Every transition is reachable with them.

### Welcome

<p align="center">
  <img src="docs/img/welcome.png" width="600" alt="Welcome screen: title, brightness policy, right-eye note, and a Begin button">
</p>

States the brightness policy up front, and takes one confirmation — which doubles as the user
gesture `requestPermission()` needs before the sensors will report anything.

### Moon calibration

<p align="center">
  <img src="docs/img/moon-calibration.png" width="600" alt="Calibration screen with crosshairs, an arrow toward the off-screen Moon, and the error in degrees">
</p>

Launch goes straight here. When the Moon is off screen an arrow points the way, and the running
error is shown in degrees so you can see it shrink as you aim.

### Sky

<p align="center">
  <img src="docs/img/sky-orion.png" width="600" alt="Orion as a dotted wireframe with Betelgeuse, Bellatrix, Meissa and Mintaka named">
</p>

Dotted wireframes and the names of stars you could actually see tonight. Nothing is drawn for a
star itself — no icon, no dot. The real star is right there through the glass; naming it is the
display's only job. There is no reticle either: it belongs to calibration, and afterwards it
would only mark a spot nothing is at.

The constellation is named by its IAU three-letter abbreviation, matching the G2 build.
Constellation names are the one label here with a standard short form, and also the widest —
"Camelopardalis" runs 163px, over a quarter of the 600px display, against 32px for "Cam". Star
names have no equivalent, since the three-letter codes name constellations rather than stars, so
those stay written out; naming the star is the point. The full name and its genitive are one
Enter away.

### Lore

<p align="center">
  <img src="docs/img/lore-orion.png" width="600" alt="Orion lore page with the 1824 Urania's Mirror plate, inverted and halftoned in red">
</p>

Mythology, plus the constellation's plate from *Urania's Mirror* (1824), inverted and halftoned
so it suits an additive display.


### The photon budget

Dark adaptation takes 20–30 minutes to build and seconds of bright light to destroy. The display
is therefore treated as a light source to be rationed, not a screen to be filled. The panel is
**additive** — a black pixel emits nothing and is fully transparent — which makes that budget
directly controllable. Three rules drive every visual decision.

**1. Red only, and only the red channel.** Rod cells peak near 500 nm and fall off sharply past
620 nm, which is what makes deep red safe. That protection is lost the moment green or blue is
mixed in — and a "reddish" colour like `#ff5040` smuggles in G:80, B:64. Every ink in
`src/theme.ts` is `rgb(N, 0, 0)`; brightness is carried entirely by N.

**2. Brightness is a setting, and it starts at the minimum.** Even red light bleaches rhodopsin if
it is bright enough. Four levels (×0.3 → ×1.0) scale every ink and the artwork together,
defaulting to the dimmest. Adjust with ▲▼ in the sky — the head aims the view, so the arrows are
free there.

**3. Light fewer pixels.** An unlit pixel emits nothing, so this is a real saving and not merely a
style. Lines are dotted rather than stroked — about a seventh of the lit pixels, and the figure
still reads because the eye completes it. Text is 4×4 Bayer dithered. Artwork is 8×8
ordered-dithered to 1 bit. Focus is a 2px border, never a glow.

The plates are by far the largest light source — tens of thousands of lit pixels against a few
thousand for the sky view — so they get all three treatments. Inverting turns paper black (and
therefore transparent) and ink bright; halftoning means shading comes from dot density rather than
from partly-lit pixels. That also took them from 1671 KB to 464 KB.

### Knowing where the display is pointing

Two unknowns stand between the sensor and a correct display, and **one gesture solves both**:

1. The panel sits in the **right lens only**, so its optical centre is not the head's forward axis.
2. The runtime's reported heading may not be true-north referenced, and may not use the axis
   convention a phone would.

Both are a single fixed rotation. The Moon is the ideal reference: its position is computed to
arcseconds by the engine's own ephemeris, it is unmistakable — so the dominant failure mode of
star-based alignment, aiming at the wrong star, cannot occur — and it is the only object bright
enough to sight *before* dark adaptation has set in.

The reticle exists only here. It is a sighting aid, and once the display knows where it points
a permanent crosshair is just lit pixels marking a spot nothing is at — so the sky view has none.

The wearer centres the real Moon in the reticle and presses Enter. At that instant the display
boresight **is** the Moon's true direction, so the correction is whatever rotation carries the
Moon from where the uncorrected pipeline places it to the centre of the display:

```
azOff  = atan2(vx, vz)
altOff = atan2(vy, hypot(vx, vz))
```

Yaw is removed first, then pitch — the same order `setBoresightOffset` composes them in. A roll
term exists too, because a sensor frame rotated about the view axis is a rotation that azimuth and
altitude simply cannot express.

Calibration degrades gracefully: `moonPhase().usableForAlignment` rejects a crescent too thin to
aim at, and the screen offers to continue when the Moon is below the horizon.

### What you can actually see tonight

Labelling a star the wearer cannot see is worse than labelling nothing. `visibility.ts` estimates
the naked-eye limiting magnitude from four inputs, and only stars brighter than it are ever named:

| Input | Source |
| --- | --- |
| Sky quality | Bortle-style class chosen in settings (city → dark site, NELM 4.0–6.5) |
| Cloud cover | Open-Meteo current conditions, keyless; skipped silently when offline |
| Moonlight | The lunar ephemeris — altitude × illuminated fraction, up to −2.2 mag |
| Twilight | Low-precision solar altitude; daylight suppresses labels entirely |

Cloud is deliberately **not** a linear dimmer. Scattered cloud barely matters — you see between
the gaps — while solid overcast ends observing outright. An earlier flat penalty left a fully
clouded rural sky at magnitude 4.3, still naming dozens of stars that were not there. The ramp now
runs 0 → −0.2 → −1.0 → −3.0 → −6.5 mag across 0–100 % cover, and the settings screen summarises
the result in a line you can act on:

```
clear · 62% moon up · mag 4.4 · ~230 stars
```

Constellation wireframes always draw regardless — only the names respond to conditions.

### Rendering notes

**The field is 14.2 degrees, not 20.** Meta quotes "20 degrees", and reading that as horizontal
is wrong by 41% of the projection scale. Three published figures settle it: 600x600 pixels, 20
degrees, and 42 pixels per degree. Those only agree if the 20 is diagonal — 600/20 would be 30
PPD, whereas a square panel with a 20 degree diagonal has a 14.2 degree horizontal field and
600/14.2 = 42.2 PPD, the published number. The config derives the horizontal field from the
diagonal and the tests assert the PPD cross-check, so the mistake cannot come back quietly.

The projection is gnomonic, so great circles map to straight lines and constellation segments are
genuinely straight in screen space. Culling is one comparison per star against a precomputed
`Z_CULL` scalar — no trigonometry in the hot loop. Horizon culling is one dot product against the
ENU "up" axis, carried into J2000 by the pipeline so it can be applied directly to catalog
vectors.

Chrome is laid out *before* star labels so labels treat it as occupied space, then drawn last so
it sits on top; both punch the wireframe out from behind their text, which on an additive display
reads as a gap in the figure rather than a black box. The focused constellation is whichever is
nearest the boresight within 14°, with 2° of hysteresis so head wobble cannot make the label
flicker.

---

## Even Realities G2

Even Hub is **phone-centric**. The code runs in a WebView *on the phone*, hosted by the Even
Realities Flutter app; the glasses are a display and input peripheral with no app logic. They do
not render HTML or CSS — they render SDK containers, and text arrives as a plain string via
`textContainerUpgrade()`.

```
  phone WebView                                     glasses
  ┌────────────────────────────────────┐           ┌─────────────┐
  │ GPS + clock ─► spatial engine      │           │  576×288 px │
  │                JD → LST → precess  │    BLE    │  16-level   │
  │                ⇒ one 3×3 matrix    │ ────────► │  green      │
  │             ─► grid builder        │           │  28×10 char │
  │                28×10 Unicode cells │           │  text grid  │
  └────────────────────────────────────┘           └─────────────┘
```

Consequences, all verified against the SDK typings:

- **No MTU chunking or byte-packing.** The SDK owns the BLE link and takes a display string, so
  payload cost is UTF-8 byte length. The levers that survive are motion gating, frame dedup,
  trailing-whitespace trim, and the dual glyph palette.
- **The grid is ~28×10, not 40×20.** No font-size API exists. 28 columns cross-checks exactly
  against a 27.5° FOV at 0.98°/column.
- **There is no yaw sensor.** `IMU_Report_Data` is `{x, y, z}` — accelerometer only, giving pitch
  and roll from gravity and nothing about azimuth. `getAppLocation()` returns a heading, but it is
  GPS course-over-ground: valid only while moving, useless for a stationary stargazer. The
  intended answer is aligning on the Moon, which is why the reticle yields to whatever occupies
  the boresight cell.

This constraint is the reason the Meta build exists as a Web App rather than a native one: the Web
App runtime exposes a fused orientation, so the problem does not arise there.

**Cell precedence:** stars always beat lines, and brighter stars beat fainter. On 280 monochrome
cells, stellar magnitude is the scarcest information there is, so it is never overwritten by
decoration. Gnomonic projection keeps segments straight, so plain Bresenham is exact; Liang-Barsky
clips first so an off-screen endpoint does not iterate thousands of out-of-bounds cells.

**Glyph palettes.** Every box-drawing and dingbat glyph is 3 UTF-8 bytes; ASCII equivalents are 1,
so the renderer carries both and downgrades per frame only when the Unicode form exceeds budget.

| | bright | med | faint | lines | cross | moon |
|---|---|---|---|---|---|---|
| Unicode | `✦` `●` | `•` | `·` | `│─╱╲` | `┼╳` | `◉` |
| ASCII | `*` `O` | `o` | `.` | `\|-/\` | `+X` | `@` |

Measured on real frames: **~270 B Unicode, ~200 B ASCII**, against an 849 B worst case and a
2000-character SDK limit.

**Constellation labels.** Each figure in view is named by its IAU three-letter abbreviation, and
three characters is exactly what makes that affordable. At 28 columns across 27.5 degrees a cell
is ~0.98 degrees, so a label spans about 2.9 degrees and costs 3 of the 280 cells. Full star
names would not fit the same budget: "Betelgeuse" spans ~10 degrees and would write straight over
its neighbours, since Orion's belt stars are only 1.35 degrees apart.

Letters need no palette entry at all. Glyph ids run 0-12 and a cell is one byte, so everything
from 32 up is free for printable ASCII: a literal cell stores its own character code, costs one
UTF-8 byte, and is identical in both palettes.

Labels are placed last, once every star, the Moon and the reticle are down, and placement is
all-or-nothing. It refuses rather than overwrite a star, and never leaves half a word behind. On
280 monochrome cells a star is the one thing that cannot be recovered from anywhere else, so a
label that finds no clear space simply does not appear.

`npm run sky` renders one frame to the terminal — the full chain, no hardware, no browser:

```
npm run sky -- --target orion
npm run sky -- --target moon --lat 51.5 --lon 0
npm run sky -- --ra 18.6156 --dec 38.7837 --lat 47.6     # aim straight at Vega
```

---

## Data

Both products build their catalogs from the same upstream sources, cached in a gitignored
`vendor/` directory so repeat builds are offline.

| Source | Provides |
| --- | --- |
| Yale Bright Star Catalogue | 2,887 stars to magnitude 5.5 |
| d3-celestial `constellations.lines.json` | 743 wireframe segments across 88 constellations |
| IAU-CSN (WGSN) | 323 official proper star names |
| *Urania's Mirror*, Sidney Hall 1824 (public domain) | 32 plates covering 67 of 88 constellations |
| Authored for this project | 88 mythology and origin entries, 60–120 words each |

Both products read one catalogue, `core/data/sky-v3.bin` (~80 KiB): a flat binary in
structure-of-arrays layout, read straight into typed arrays with no parse step. A JSON trailer
carries per-constellation segment ranges, the 88 IAU names and genitives, and proper star names
matched to catalogue entries by position within 2 arcminutes.

The format lives in `core` rather than inside either product because it describes where things
are, not how they are drawn. That per-constellation grouping is also what makes labelling
possible at all: an earlier version flattened every figure into one undifferentiated segment
soup, so a renderer could draw a constellation without ever knowing which one it was.

A deliberate choice in both: **constellation line vertices carry their own coordinates rather than
indexing into the star list.** The two datasets are independent upstream, so binding them would
need a fuzzy cross-match that breaks whenever the magnitude cut changes. Keeping them separate
costs about 10 KB and removes that entire class of failure.

Parsing BSC5 has one trap worth naming: a handful of its 9,110 entries carry blank position
fields, and `Number("   ")` is `0`, not `NaN`. A naive finite-check silently admits them as
phantom stars at RA 0h / Dec 0 with magnitude 0 — right at the top of a brightness-sorted catalog.
Both builders reject blank fields explicitly.

The 21 far-southern constellations Sidney Hall never drew fall back to a rendering of their own
wireframe, generated from catalog geometry — artwork that always exists:

<p align="center">
  <img src="docs/img/wireframe-fallback.png" width="520" alt="Crux rendered as a dotted wireframe in place of a missing plate">
</p>

---

## Running it

npm workspaces. From the repository root:

```bash
npm install        # installs all three workspaces
npm test           # 149 tests
npm run typecheck
```

**Meta Ray-Ban Display**

```bash
cd meta-display
npm run build:catalog     # vendor catalogues  -> core/data/sky-v3.bin
npm run fetch:plates      # Urania's Mirror    -> public/plates/ + lore.json
npm run dev               # http://localhost:5173
npm run build             # static bundle, ~15 KB gzipped
```

With no sensor present the app falls back to **mock orientation** after one second: arrow keys pan
the sky, and dragging with the mouse looks around as though grabbing the sky itself. That is also
how it behaves under the Meta Ray-Ban Display Simulator extension, so one build is drivable both
on the desktop and on the glasses. Deploy the build output to any HTTPS static host — `base` is
relative, so a subdirectory works.

**Even Realities G2**

```bash
cd even-g2
npm run build:catalog     # delegates to core; both products read one catalogue
npm run sky -- --target orion
```

### Verification harnesses

Two tools exist because **the display is the product, and unit tests do not look at it.**

```bash
cd meta-display
npm run shots     # drive every screen in a real browser, capture to shots/
npm run track     # sweep the orientation adapter and measure how the view follows
```

`npm run shots` earned its place immediately. The geometry suite was fully green while the glasses
would have shown *Lepus where Orion belonged*, because the smoothing filter was pushing a
left-handed view basis through a quaternion — which can only represent proper rotations. A
screenshot caught it in one glance; no unit test had.

`npm run track` sweeps a head turn through the adapter, because a static pose only proves "given
orientation X, draw X" and says nothing about tracking:

```
mid-turn: wanted az 211.0  showing 209.0  (lag 2.0 deg)
settled:  wanted az 240.0  showing 240.0  (error 0.00 deg)
pitch:    wanted alt 10.0  showing 10.00
```

Both freeze the clock and location and inject orientation, so runs are reproducible.

---

## Testing

149 tests: 55 for the engine, 55 for the G2 renderer, 39 for the Meta build. They are pinned to
**structural invariants rather than golden values**, so they survive refactoring and a sign error
cannot hide behind a number someone once recorded.

- Polaris sits at an altitude equal to observer latitude, at any hour angle
- At the pole, altitude equals declination for every star
- A star at `LST == RA` lands on the meridian
- The matrix chain agrees with the closed-form alt/az equations to 1e-10
- Every rotation stays orthonormal; precession is identity at J2000.0
- Aiming at any catalogued star lands it in the boresight cell, and it stays there under jitter
- The projection is gnomonic to within a thousandth of a pixel
- `upJ2000` dotted with a star vector reproduces its altitude exactly as the closed form gives it
- The sensor adapter agrees with `enuToView` to twelve decimal places, so the mock and sensor
  paths cannot silently drift apart
- Moon calibration recovers an arbitrary mis-aim to the centre pixel

The lunar ephemeris is validated against Meeus's worked Example 47.a, split so failures localise:
the fundamental arguments are checked to full precision — closed-form, so any error is a typo —
while the assembled position is checked against the achieved **0.001° longitude / 0.005° latitude**.
Parallax has its own tests: that it reaches ~1°, varies with hour angle, always displaces the Moon
*toward* the horizon, and vanishes for an observer at the geocentre.

`meta-display/test/orientation.test.ts` also pins a gimbal degeneracy worth knowing about: with the
head level, `alpha` and `gamma` both yaw, so the reported angles are ambiguous even though the
resulting matrix is correct.

---

## Configuration

The values most likely to want tuning are isolated to one constant each.

| Constant | File | Controls |
| --- | --- | --- |
| `DIAGONAL_FOV_DEG` | `meta-display/src/config.ts` | Waveguide field; sets projection scale |
| `MOUNT_ROLL_DEG` | `meta-display/src/config.ts` | Sensor-frame roll correction |
| `BRIGHTNESS_LEVELS` | `meta-display/src/theme.ts` | The four brightness multipliers |
| `LABEL_MAX_ON_SCREEN` | `meta-display/src/config.ts` | Star-name density |
| `FOCUS_MAX_DEG` | `meta-display/src/config.ts` | How near the boresight a constellation must be |
| `GRID`, `OPTICS` | `even-g2/src/config.ts` | Character grid and FOV — the G2 calibration point |

The boresight offset solved by Moon calibration persists in `localStorage`, so it survives
restarts and only needs redoing if the fit changes.

---

## Credits

Star positions from the Yale Bright Star Catalogue; constellation figures from
[d3-celestial](https://github.com/ofrohn/d3-celestial); star names from the IAU Working Group on
Star Names; constellation artwork from *Urania's Mirror* (Sidney Hall, 1824), public domain via
Wikimedia Commons; weather from [Open-Meteo](https://open-meteo.com). Astronomical algorithms
follow Meeus and the IAU 1976/1982 standards, implemented directly with no runtime dependencies.
