# AstroLens

**Point your head at the sky; the constellations draw themselves.**

A smart-glasses stargazing guide built on a from-scratch astronomy engine — hand-rolled from
Meeus and the IAU standards, with no runtime dependencies.

<p align="center">
  <img src="docs/img/sky-orion.png" width="620" alt="Orion drawn as a dotted wireframe with star names on a black field">
</p>

| Package | Target | What it does |
| --- | --- | --- |
| **`meta-display/`** | Meta Ray-Ban Display | Web App running on the glasses. Dotted vector wireframes, dithered red-on-black, Moon calibration, mythology and 1824 engravings. |
| **`core/`** | — | The astronomy engine: time and sidereal angle, reference frames, precession, the lunar ephemeris. |

**Contents** · [How it works](#how-it-works) · [Meta Ray-Ban Display](#meta-ray-ban-display) ·
[Data](#data) · [Running it](#running-it) ·
[Testing](#testing) · [Configuration](#configuration)

---

## How it works

*Where a star is* does not depend on how it's drawn, so that logic lives in `core/` on its own,
separate from the rendering and display code in `meta-display/`.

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

Precession is applied because it is not negligible — about 0.36° by 2026, enough to matter over a
season of observing — and it folds into the same matrix product for free. It is recomputed only
when the epoch moves by more than a day, since it drifts ~0.014 arcsec/hour.

### What lives in `core/`

| `core/` module | Contents |
| --- | --- |
| `mat3.ts` | Row-major 3×3 over `Float64Array`, allocation-free — every op writes into a caller-supplied output |
| `time.ts` | Julian Date, GMST (IAU 1982), Local Sidereal Time |
| `frames.ts` | Equatorial→ENU, ENU→view, IAU-1976 precession, `SkyTransform`, closed-form `altAzOf` |
| `moon.ts` | Truncated ELP-2000/82 lunar ephemeris, topocentric parallax, phase |
| `catalog3.ts` | Binary catalogue codec: positions, constellation ranges, star names |
| `constellation-names.ts` | The 88 IAU abbreviations, names and Latin genitives |

Anything that knows about a *display* stays out of `core/`. Projection, chrome, and rendering are
entirely `meta-display`'s concern, and `core/` imports nothing from it — the display resolves the
engine by name (`@core/frames.js`) rather than reaching into it.

### The Moon, twice over

`core/moon.ts` is topocentric throughout, and that is not a detail. **The Moon is close enough
that where you stand changes where it appears** — geocentric and topocentric directions differ by
up to 1.01°, measured. Worse, the offset varies with hour angle rather than being constant, so it
cannot be calibrated away as a fixed bias; it would drift through the night. `parallaxOffset()`
exposes the correction so it can be asserted on rather than trusted.

The Meta build leans on this twice, for different reasons: to fix its own boresight — the lens
sits off the head's forward axis, and the sensor's heading convention isn't guaranteed — by
sighting the real Moon against the computed one, and separately to work out how much moonlight is
washing out the sky for the visibility model.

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

The constellation is named by its IAU three-letter abbreviation.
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

## Data

The catalog is built from the following upstream sources, cached in a gitignored
`vendor/` directory so repeat builds are offline.

| Source | Provides |
| --- | --- |
| Yale Bright Star Catalogue | 2,887 stars to magnitude 5.5 |
| d3-celestial `constellations.lines.json` | 743 wireframe segments across 88 constellations |
| IAU-CSN (WGSN) | 323 official proper star names |
| *Urania's Mirror*, Sidney Hall 1824 (public domain) | 32 plates covering 67 of 88 constellations |
| Authored for this project | 88 mythology and origin entries, 60–120 words each |

meta-display reads one catalogue, `core/data/sky-v3.bin` (~80 KiB): a flat binary in
structure-of-arrays layout, read straight into typed arrays with no parse step. A JSON trailer
carries per-constellation segment ranges, the 88 IAU names and genitives, and proper star names
matched to catalogue entries by position within 2 arcminutes.

The format lives in `core` rather than inside `meta-display` because it describes where things
are, not how they are drawn. That per-constellation grouping is also what makes labelling
possible at all: an earlier version flattened every figure into one undifferentiated segment
soup, so a renderer could draw a constellation without ever knowing which one it was.

A deliberate choice here: **constellation line vertices carry their own coordinates rather than
indexing into the star list.** The two datasets are independent upstream, so binding them would
need a fuzzy cross-match that breaks whenever the magnitude cut changes. Keeping them separate
costs about 10 KB and removes that entire class of failure.

Parsing BSC5 has one trap worth naming: a handful of its 9,110 entries carry blank position
fields, and `Number("   ")` is `0`, not `NaN`. A naive finite-check silently admits them as
phantom stars at RA 0h / Dec 0 with magnitude 0 — right at the top of a brightness-sorted catalog.
The builder rejects blank fields explicitly.

The 21 far-southern constellations Sidney Hall never drew fall back to a rendering of their own
wireframe, generated from catalog geometry — artwork that always exists:

<p align="center">
  <img src="docs/img/wireframe-fallback.png" width="520" alt="Crux rendered as a dotted wireframe in place of a missing plate">
</p>

---

## Running it

npm workspaces. From the repository root:

```bash
npm install        # installs both workspaces
npm test           # 94 tests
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

94 tests: 55 for the engine, 39 for the Meta build. They are pinned to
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

The boresight offset solved by Moon calibration persists in `localStorage`, so it survives
restarts and only needs redoing if the fit changes.

---

## Credits

Star positions from the Yale Bright Star Catalogue; constellation figures from
[d3-celestial](https://github.com/ofrohn/d3-celestial); star names from the IAU Working Group on
Star Names; constellation artwork from *Urania's Mirror* (Sidney Hall, 1824), public domain via
Wikimedia Commons; weather from [Open-Meteo](https://open-meteo.com). Astronomical algorithms
follow Meeus and the IAU 1976/1982 standards, implemented directly with no runtime dependencies.
