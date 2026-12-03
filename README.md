# snowfall-canvas

Canvas 2D snowfall for decorative overlays on an existing canvas, without runtime dependencies or injected markup and styles.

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

Run after the markup exists:

```ts
import { SnowfallCanvas } from 'snowfall-canvas';

const snow = new SnowfallCanvas({
  container: '.snow-overlay',
  canvas: '.snow-canvas',
});
snow.start(); // initializes lazily
// On removal: snow.destroy();
```

Give the container a nonzero size and make the canvas cover it. Use a contrasting page background to see the snow. Decorative overlays should use `aria-hidden="true"` and `pointer-events: none`.

String options accept DOM ids or CSS selectors. An exact id takes priority; otherwise, the first element matching the selector is used. You can also pass DOM elements directly. Each id or selector must match an element.

Small flakes use squares; larger foreground flakes use circles, with softly correlated size and fall speed.

## API

`SnowfallCanvas`, mutable `defaultConfig`, and the types `SnowConfig`, `SnowConfigInput`, `SnowfallCanvasOptions`, and `Range` are exported. Both ESM and CommonJS are supported.

### Constructor

`new SnowfallCanvas(options)` creates an instance. Rendering starts when you call `start()`.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `canvas` | `HTMLCanvasElement \| string` | Required | Dedicated canvas, its DOM id, or a CSS selector. |
| `container` | `HTMLElement \| string` | Required | Element whose client size defines the drawing area, its DOM id, or a CSS selector. |
| `config` | `SnowConfigInput` | `undefined` | Optional overrides below. |

### Configuration

To customize the elements from Quick start, replace the constructor and start call with:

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
| `size` | `Range` | `[0.6, 3]` | Flake diameter/side range in CSS px. |
| `swingSpeed` | `Range` | `[0.2, 0.8]` | Horizontal oscillation speed in radians/s; either sign is allowed. |
| `fallSpeed` | `Range` | `[40, 80]` | Downward speed in CSS px/s. |
| `amplitude` | `Range` | `[20, 45]` | Horizontal oscillation amplitude in CSS px; either sign is allowed. |
| `color` | `string` | `'rgb(225,225,225)'` | Canvas `fillStyle` string, including alpha if desired. |
| `dprCap` | `number` | `1` | Positive upper limit on effective DPR; values below 1 are allowed. |
| `adaptivePerformance` | `boolean` | `true` | Reduce quality when frame intervals remain slow; set false for fixed quality. |
| `respectReducedMotion` | `boolean` | `true` | Suspend for `prefers-reduced-motion: reduce`, including live changes. |

Omitted and `undefined` overrides use `defaultConfig`. Counts are floored and negative counts become zero, consistently in constructors and setters. `amount` may exceed 10,000 because it represents density. The actual count is capped separately. The 10,000 ceiling is a preliminary engineering guard, not a profiling result or a guarantee of FPS.

Numbers must be finite and within JavaScript's safe numeric magnitude. Ranges must contain exactly two ordered finite numbers, with a safely representable span; `size` and `fallSpeed` endpoints must be nonnegative. `dprCap` must be positive, booleans must be booleans, and color must be a string. Invalid inputs throw `TypeError` or `RangeError` before changing the instance configuration. Canvas handles CSS color syntax; invalid CSS colors follow browser Canvas behavior. Missing/wrong elements and unavailable 2D contexts also throw. Invalid CSS selector syntax throws `SyntaxError` unless the string matches an exact id.

Each instance copies all four ranges. Mutating input ranges or exported `defaultConfig` later cannot alter existing instances. Editing valid defaults still affects future instances.

### Methods and resizing

| Method | Behavior |
| --- | --- |
| `init(): void` | Read size and attach observers/listeners once. Optional before `start()`. |
| `start(): void` | Initialize if necessary and request animation. Automatic pause reasons still apply. |
| `stop(): void` | Clear the run request and cancel rendering, preserving the last frame. |
| `destroy(): void` | Stop, remove subscriptions, cancel queued work, and release particle arrays. Terminal: every subsequent public method does nothing. |
| `requestResize(): void` | Coalesce size checks on the next animation frame. |
| `setAmount(amount: number): void` | Update density, keeping surviving particles and the current quality budget. |
| `setMaxParticles(maxParticles: number): void` | Update the particle cap using the same normalization as construction. |

Repeated lifecycle calls are safe. Hidden tabs, zero size/count, reduced motion (when `respectReducedMotion` is enabled), offscreen containers, and lost 2D contexts suspend rendering while preserving the run request. Rendering resumes only when every pause reason clears. A manual `stop()` always wins. Offscreen detection uses `IntersectionObserver` when available; without it the other pause reasons still work. Context restoration reapplies the transform and resumes eligible instances.

An unchanged resize preserves the buffer and particle state. A real buffer resize can clear a stopped image without restarting it. Surviving positions scale with layout size; changing DPR alone preserves logical positions. Setting count to zero explicitly clears the image. Resizing uses `ResizeObserver` plus window/DPR changes; without it, window resize and `requestResize()` remain available.

The library exclusively owns the supplied canvas buffer and its 2D state. Do not share it with another renderer. Multiple instances need separate canvases. `destroy()` leaves the last image; removing the canvas or clearing it yourself is the owner's choice.

## Frameworks and SSR

Imports are safe without DOM globals. Construct only after mount; always destroy on cleanup. A destroyed instance cannot be reused, including during React Strict Mode effect replay.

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

These examples show lifecycle integration, not a framework support matrix. No React/Vue runtime dependency or wrapper package is needed.

## Density, quality, and limits

Nominal count is `floor(amount × width × height / (1920 × 1080) / effectiveDpr)`, bounded by `maxParticles` and any adaptive budget. CSS dimensions determine density; buffer dimensions determine resolution.

By default, `dprCap: 1` keeps buffer resolution and nominal density independent of display DPR within the buffer limits below. Set `dprCap` to `1.25` or `2` explicitly for higher resolution on high-DPR displays; this also reduces nominal particle count.

Device DPR is normalized to at least `1`, then capped by `dprCap`, adaptive quality, and buffer limits: 16,777,216 pixels and 8,192 pixels per side. Large containers may therefore render below DPR 1. These are protective engineering limits, not universal browser allocation guarantees. A single RGBA buffer at the area limit is about 64 MiB; browser/GPU memory can be higher.

With adaptation enabled, an exponential average of frame intervals above 22 ms can lower DPR to `1.25` when currently higher and reduce particle count by about 25%, with a floor of 200. Counts already below 200 are preserved. Adjustments happen at most once per 1.5 seconds. Frame intervals reflect the display and surrounding page too; disable adaptation on intentionally low-refresh displays or for comparisons. Reductions persist through resize and setters for the instance's lifetime. There is no automatic quality recovery; recreate the instance to reset it.

Motion uses elapsed time clamped to 50 ms: very slow frames slow the simulation rather than causing large jumps.

## Browser support

Rendering requires Canvas 2D, animation frames, modern JavaScript, and a browser DOM. Observers have the fallbacks described above. Server-side imports require Node.js ≥20.19.

Automated browser checks cover Chromium, Firefox, and WebKit. Specific Safari/iOS versions, physical mobile devices, and framework runtimes are not covered by those checks.

## License

MIT
