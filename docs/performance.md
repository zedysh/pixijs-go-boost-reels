# Performance

Budgets, what was measured, how, and what has not been measured yet.

## Budgets

| | Budget | Why |
| --- | --- | --- |
| JS + CSS before the first frame (gzip) | 300 KB | PixiJS, React, Redux and GSAP are the floor; the game's own code is the rest. |
| Images and fonts before the first frame | 200 KB at 1×, 250 KB at 2× | One symbol atlas, a backdrop, a frame and four font files. |
| Audio files | 0 | All sound is synthesised. |
| Loaded after the first frame | no limit, but never blocking | Spine and its coin, only needed for a big win. |
| Frame rate | 60 fps on a mid-range phone in HD, never under 42 fps for 3 s without switching to Lite | The governor enforces the second half. |
| Device pixel ratio | capped at 2 (HD), 1 (Lite) | A 3× phone would quadruple fill-rate for no visible gain. |

## Measured

Production build (`npm run build`), served by `vite preview`, loaded in headless Chrome at 1440 × 900, device pixel ratio 1. Sizes are of the files requested before the HTML splash is removed. Measured 28 November 2026.

| | Measured | Budget |
| --- | --- | --- |
| JS + CSS before the first frame (gzip) | **289 KB** | 300 KB |
| Images and fonts before the first frame (1×) | **142 KB** | 200 KB |
| Requests before the first frame | 30 | — |
| Loaded later | Spine runtime (57 KB gzip) and coin | — |

### Not measured yet

- **Frame rate, memory and draw calls on real devices.** Everything above ran in headless Chrome with software rendering, which says nothing useful about a phone's GPU. The numbers that matter (fps in idle, spin, cascade and big-win states; GPU memory; draw calls) need a real iPhone and a mid-range Android. How to take them is below; this table is waiting for them.

| Device | Idle fps | Spin fps | Big-win fps | Draw calls (idle) | Notes |
| --- | --- | --- | --- | --- | --- |
| _to do_ | | | | | |

## How to measure

- **Frame rate:** open the game with `?debug`: the panel shows the governor's half-second average, and its buttons force a big win or a long cascade so the heavy states can be profiled on demand. Or use the Performance panel in Chrome DevTools with the phone attached over USB.
- **Draw calls and textures:** the [PixiJS DevTools](https://pixijs.io/devtools/) extension, or Spector.js for a single frame.
- **Load:** DevTools Network panel with cache disabled and "Fast 4G" throttling; note what arrives before the splash goes.
- **Governor:** `?noauto` turns it off so a slow device stays in HD while you profile.

## What keeps it fast

**Load**
- The HTML paints a splash before any script runs.
- PixiJS runs with `skipExtensionImports`: only events and filters are registered. The WebGPU and Canvas back ends stay in chunks that are never fetched; the WebGL one is `modulepreload`ed.
- All eleven symbols are one atlas, shipped at two sizes; the scene picks by device pixels per cell.
- The backdrop is out of focus on purpose, which is why it can be a 15 KB WebP.
- There are no audio files to download or decode.
- Spine (runtime and coin) loads when the browser is idle, with a 2.5 s timeout so it still loads in a game that renders every frame.

**Frames**
- A spinning reel is one `TilingSprite` scrolling a pre-smeared strip: motion blur with no filter pass.
- Symbols are pooled sprites behind a single mask. A cascade moves existing sprites; it does not create them.
- The only filter is the shine across winning symbols: one pass over one small layer, only while a win is showing, HD only.
- Text that changes is `BitmapText`. Particles are one `ParticleContainer`, pooled, capped by a budget (420 in HD, 140 in Lite).
- Nothing is allocated in the ticker callback.
- Device pixel ratio is capped at 2.

**Lite mode** (toggle, and offered automatically when HD stays under 42 fps for three seconds): resolution 1, no MSAA, no shine filter, no parallax or camera punch, no equaliser, a third of the particles.
