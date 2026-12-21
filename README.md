# snowfall-canvas

A Canvas 2D snowfall effect for decorative overlays. It draws on an existing canvas, has no runtime dependencies, and does not inject markup or styles.

[![npm](https://img.shields.io/npm/v/snowfall-canvas.svg?colorB=brightgreen)](https://www.npmjs.com/package/snowfall-canvas)
[![NPM Downloads](https://img.shields.io/npm/dm/snowfall-canvas.svg?style=flat)](https://www.npmjs.com/package/snowfall-canvas)

[Demo](https://codepen.io/ux-ui/pen/zxBGXgm)

## Installation

```bash
npm install snowfall-canvas
```

## Quick start

```html
<div class="snow-overlay">
  <canvas class="snow-canvas" aria-hidden="true"></canvas>
</div>
```

```css
.snow-overlay { position: fixed; inset: 0; pointer-events: none; }
.snow-canvas { display: block; width: 100%; height: 100%; pointer-events: none; }
```

Run this code after the elements are in the DOM:

```ts
import { SnowfallCanvas } from 'snowfall-canvas';

const snow = new SnowfallCanvas({
  container: '.snow-overlay',
  canvas: '.snow-canvas',
});
snow.start(); // initializes lazily
// On removal: snow.destroy();
```

Give the container a nonzero size and make the canvas cover it. Use a contrasting page background so the snow is visible. Decorative overlays should use `aria-hidden="true"` and `pointer-events: none`.

String options accept DOM IDs or CSS selectors. The library checks for an exact ID first, then uses the first selector match. You can also pass DOM elements directly. Each ID or selector must match an element.

Small flakes are drawn as squares and larger foreground flakes as circles. Larger flakes tend to fall faster.

## API

The package exports `SnowfallCanvas`, mutable `defaultConfig`, and the types `SnowConfig`, `SnowConfigInput`, `SnowfallCanvasOptions`, and `Range`. Both ESM and CommonJS are supported.

### Constructor

`new SnowfallCanvas(options)` creates an instance. Rendering starts when you call `start()`.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `canvas` | `HTMLCanvasElement \| string` | Required | A dedicated canvas, its DOM ID, or a CSS selector. |
| `container` | `HTMLElement \| string` | Required | The element whose client size defines the drawing area, its DOM ID, or a CSS selector. |
| `config` | `SnowConfigInput` | `undefined` | Optional overrides for the settings below. |

### Configuration

To customize the snowfall using the elements from Quick start, replace the constructor and start call with:

```ts
const snow = new SnowfallCanvas({
  container: '.snow-overlay',
  canvas: '.snow-canvas',
  config: { amount: 2000, maxParticles: 3000, size: [0.6, 3], color: '#e1e1e1' },
});
snow.start();
```

`Range` is a readonly `[min, max]` pair of numbers.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `amount` | `number` | `1500` | Density at 1920×1080 CSS pixels and DPR 1. |
| `maxParticles` | `number` | `2500` | Maximum active particles; normalized values above 10,000 throw `RangeError`. |
| `size` | `Range` | `[0.6, 3]` | Range of flake diameters or side lengths in CSS px. |
| `swingSpeed` | `Range` | `[0.2, 0.8]` | Horizontal oscillation speed in radians/s; either sign is allowed. |
| `fallSpeed` | `Range` | `[40, 80]` | Downward speed in CSS px/s. |
| `amplitude` | `Range` | `[20, 45]` | Horizontal oscillation amplitude in CSS px; either sign is allowed. |
| `color` | `string` | `'rgb(225,225,225)'` | Canvas `fillStyle` string, including alpha if desired. |
| `dprCap` | `number` | `1` | Positive upper limit on effective DPR; values below 1 are allowed. |
| `adaptivePerformance` | `boolean` | `true` | Reduce quality when frame intervals stay long; set false for fixed quality. |
| `respectReducedMotion` | `boolean` | `true` | Suspend rendering when `prefers-reduced-motion: reduce` matches, including when the preference changes at runtime. |

Omitted settings and those set to `undefined` use the values from `defaultConfig`. The constructor and setters round counts down to integers and clamp negative counts to zero. `amount` may exceed 10,000 because it represents density. The actual count is capped separately. The 10,000-particle limit is a preliminary safeguard, not based on profiling, and does not guarantee any frame rate.

Numbers must be finite and their absolute values must not exceed JavaScript's maximum safe integer. Each range must contain exactly two finite numbers in order from minimum to maximum, with a safely representable span; `size` and `fallSpeed` endpoints must be nonnegative. `dprCap` must be positive, boolean settings must have boolean values, and color must be a string. Invalid inputs throw `TypeError` or `RangeError` before changing the instance configuration. The browser's Canvas API handles CSS color syntax, including invalid colors. The constructor also throws if an element is missing or of the wrong type, or if a 2D context is unavailable. Invalid CSS selector syntax throws `SyntaxError` unless the string matches an exact ID.

Each instance copies all four ranges. Later changes to the input ranges or the exported `defaultConfig` do not affect existing instances. Valid changes to the defaults apply to future instances.

### Methods and resizing

| Method | Behavior |
| --- | --- |
| `init(): void` | Read the size and attach observers and listeners once. Optional before `start()`. |
| `start(): void` | Initialize if necessary and request animation. Automatic pauses still apply. |
| `stop(): void` | Cancel the run request and stop rendering, preserving the last frame. |
| `destroy(): void` | Stop, remove subscriptions, cancel queued work, and release particle arrays. All subsequent calls to public methods have no effect. |
| `requestResize(): void` | Combine pending size checks into one on the next animation frame. |
| `setAmount(amount: number): void` | Update density, keeping surviving particles and the current quality budget. |
| `setMaxParticles(max: number): void` | Update the particle cap using the same normalization as the constructor. |

Repeated lifecycle calls are safe. Rendering pauses when the tab is hidden, the drawing area or particle count is zero, reduced motion is requested (when `respectReducedMotion` is enabled), the container is offscreen, or the 2D context is lost. The run request remains in effect. Rendering resumes only when none of these conditions apply. If you call `stop()`, it will not resume automatically. Offscreen detection uses `IntersectionObserver` when available; without it, the other pause conditions still apply. When the context is restored, the library reapplies the transform and resumes rendering if it is still requested and no pause conditions remain.

If the size and DPR have not changed, a resize check leaves the buffer and particle state intact. Resizing the buffer can clear the last frame while rendering remains stopped. The positions of surviving particles scale with the layout size; changing DPR alone preserves their logical positions. The library clears the image when the particle count drops from a nonzero value to zero, except during `destroy()`. The library uses `ResizeObserver` and listens for window resize and DPR changes. Without that observer, window resize and `requestResize()` remain available.

The library has exclusive control of the supplied canvas buffer and its 2D state. Do not share it with another renderer. Multiple instances need separate canvases. `destroy()` leaves the last frame intact. You can remove or clear the canvas yourself.

## Frameworks and SSR

You can import the package without DOM globals. Create the instance only after mount and always destroy it on cleanup. A destroyed instance cannot be reused, including during React Strict Mode effect replay.

```tsx
'use client'; // Next.js client component
import { useEffect, useRef } from 'react';
import { SnowfallCanvas } from 'snowfall-canvas';

export function Snow() {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!wrap.current || !canvas.current) return;
    const snow = new SnowfallCanvas({ container: wrap.current, canvas: canvas.current });
    snow.start();
    return () => snow.destroy();
  }, []);
  return <div ref={wrap} className="snow-overlay"><canvas ref={canvas} className="snow-canvas" aria-hidden="true" /></div>;
}
```

Use the `.snow-overlay` and `.snow-canvas` CSS from Quick start. Create a fresh instance inside every effect setup.

```vue
<template>
  <div ref="wrap" class="snow-overlay"><canvas ref="canvas" class="snow-canvas" aria-hidden="true" /></div>
</template>
<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { SnowfallCanvas } from 'snowfall-canvas';
const wrap = ref<HTMLElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
let snow: SnowfallCanvas | undefined;
onMounted(() => {
  if (!wrap.value || !canvas.value) return;
  snow = new SnowfallCanvas({ container: wrap.value, canvas: canvas.value });
  snow.start();
});
onBeforeUnmount(() => snow?.destroy());
</script>
```

These examples illustrate lifecycle integration, not framework compatibility. No React/Vue runtime dependency or wrapper package is needed.

## Density, quality, and limits

The nominal particle count is `floor(amount × width × height / (1920 × 1080) / effectiveDpr)`, bounded by `maxParticles` and any adaptive budget. CSS dimensions determine density; buffer dimensions determine resolution.

By default, `dprCap: 1` keeps buffer resolution and nominal density independent of display DPR within the buffer limits below. Set `dprCap` to `1.25` or `2` for higher resolution on high-DPR displays. This also reduces the nominal particle count.

The library normalizes device DPR to at least `1`, then caps it based on `dprCap`, adaptive quality, and two buffer limits: 16,777,216 pixels and 8,192 pixels per side. Large containers may therefore render below DPR 1. These limits are safeguards. They do not guarantee that every browser can allocate a buffer of that size. A single RGBA buffer at the area limit is about 64 MiB; browser and GPU memory usage can be higher.

With adaptation enabled, when the exponential average of frame intervals exceeds 22 ms, the library can lower DPR to `1.25` if it is higher and reduce the particle count by about 25%, with a floor of 200. Counts already below 200 are preserved. Adjustments happen at most once per 1.5 seconds. Frame intervals also depend on the display and the rest of the page. Disable adaptation on intentionally low-refresh displays or when making comparisons. Quality reductions persist for the lifetime of the instance, even after resizing or calling setters. There is no automatic quality recovery; recreate the instance to reset it.

The simulation caps elapsed time per frame at 50 ms. On very slow frames, the snow moves more slowly rather than jumping large distances.

## Browser support

Rendering requires Canvas 2D, animation frames, modern JavaScript, and a browser DOM. The observer fallbacks are described above. Server-side imports require Node.js ≥20.19.

Automated browser checks cover Chromium, Firefox, and WebKit. Specific Safari/iOS versions, physical mobile devices, and framework runtimes are not covered by those checks.

## License

[MIT](./LICENSE)
