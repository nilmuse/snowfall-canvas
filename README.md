# snowfall-canvas

A compact Canvas 2D snowfall for an existing canvas. No runtime dependencies, injected DOM, or styles. Small flakes use squares; larger foreground flakes use circles, with softly correlated size and fall speed.

[![npm](https://img.shields.io/npm/v/snowfall-canvas.svg)](https://www.npmjs.com/package/snowfall-canvas)

Development prerelease: `3.1.0-dev.0` uses the npm `dev` channel. The `latest` channel remains stable.

## Quick start

```sh
npm install snowfall-canvas@dev
```

```html
<div id="snow-wrap"><canvas id="snow" aria-hidden="true"></canvas></div>
```

```css
#snow-wrap { position: fixed; inset: 0; pointer-events: none; }
#snow { display: block; width: 100%; height: 100%; pointer-events: none; }
```

Run after the markup exists:

```ts
import { SnowfallCanvas } from 'snowfall-canvas';

const snow = new SnowfallCanvas({ canvas: 'snow', container: 'snow-wrap' });
snow.start(); // initializes lazily
// On removal: snow.destroy();
```

Give the container a nonzero size and make the canvas cover it. Use a contrasting page background to see the snow. Decorative overlays should use `aria-hidden="true"` and `pointer-events: none`.

## Configuration

`SnowfallCanvas`, mutable `defaultConfig`, and the types `SnowConfig`, `SnowConfigInput`, `SnowfallCanvasOptions`, and `Range` are exported. Both ESM and CommonJS are supported.

| Constructor option | Type | Meaning |
| --- | --- | --- |
| `canvas` | `HTMLCanvasElement` or string | Dedicated canvas, or its DOM id without `#`. |
| `container` | `HTMLElement` or string | Element whose client size defines the drawing area. |
| `config` | `SnowConfigInput` | Optional overrides below. |

```ts
const snow = new SnowfallCanvas({
  canvas: 'snow',
  container: 'snow-wrap',
  config: { amount: 2000, maxParticles: 3000, size: [0.6, 3], color: '#e1e1e1' },
});
snow.start();
```

| Setting | Default | Meaning |
| --- | --- | --- |
| `amount` | `1500` | Density at 1920×1080 CSS pixels and DPR 1. |
| `maxParticles` | `2500` | Maximum active particles; normalized values above 10,000 throw `RangeError`. |
| `size` | `[0.6, 3]` | Flake diameter/side range in CSS px. |
| `swingSpeed` | `[0.2, 0.8]` | Horizontal oscillation speed in radians/s; either sign is allowed. |
| `fallSpeed` | `[40, 80]` | Downward speed in CSS px/s. |
| `amplitude` | `[20, 45]` | Horizontal oscillation amplitude in CSS px; either sign is allowed. |
| `color` | `'rgb(225,225,225)'` | Canvas `fillStyle` string, including alpha if desired. |
| `dprCap` | `2` | Positive upper limit on effective DPR; values below 1 are allowed. |
| `adaptivePerformance` | `true` | Reduce quality when frame intervals remain slow; set false for fixed quality. |
| `respectReducedMotion` | `true` | Suspend for `prefers-reduced-motion: reduce`, including live changes. |

Omitted and `undefined` overrides use `defaultConfig`. Counts are floored and negative counts become zero, consistently in constructors and setters. `amount` may exceed 10,000 because it represents density. The actual count is capped separately. The 10,000 ceiling is a preliminary engineering guard, not a profiling result or a guarantee of FPS.

Numbers must be finite and within JavaScript's safe numeric magnitude. Ranges must contain exactly two ordered finite numbers, with a safely representable span; `size` and `fallSpeed` endpoints must be nonnegative. `dprCap` must be positive, booleans must be booleans, and color must be a string. Invalid inputs throw `TypeError` or `RangeError` before changing the instance configuration. Canvas handles CSS color syntax; invalid CSS colors follow browser Canvas behavior. Missing/wrong elements and unavailable 2D contexts also throw.

Each instance copies all four ranges. Mutating input ranges or exported `defaultConfig` later cannot alter existing instances. Editing valid defaults still affects future instances.

## Lifecycle and resizing

| Method | Behavior |
| --- | --- |
| `init()` | Read size and attach observers/listeners once. Optional before `start()`. |
| `start()` | Initialize if necessary and request animation. Automatic pause reasons still apply. |
| `stop()` | Clear the run request and cancel rendering, preserving the last frame. |
| `destroy()` | Stop, remove subscriptions, cancel queued work, and release particle arrays. Terminal: every subsequent public method does nothing. |
| `requestResize()` | Coalesce size checks on the next animation frame. |
| `setAmount(number)` | Update density, keeping surviving particles and the current quality budget. |
| `setMaxParticles(number)` | Update the particle cap using the same normalization as construction. |

Repeated lifecycle calls are safe. Hidden tabs, zero size/count, reduced motion, offscreen containers, and lost 2D contexts suspend rendering while preserving the run request. Rendering resumes only when every pause reason clears. A manual `stop()` always wins. Offscreen detection uses `IntersectionObserver` when available; without it the other pause reasons still work. Context restoration reapplies the transform and resumes eligible instances.

An unchanged resize preserves the buffer and particle state. A real buffer resize can clear a stopped image without restarting it. Surviving positions scale with layout size; changing DPR alone preserves logical positions. Setting count to zero explicitly clears the image. Resizing uses `ResizeObserver` plus window/DPR changes; without it, window resize and `requestResize()` remain available.

The library exclusively owns the supplied canvas buffer and its 2D state. Do not share it with another renderer. Multiple instances need separate canvases. `destroy()` leaves the last image; removing the canvas or clearing it yourself is the owner's choice.

## Density, quality, and limits

Nominal count is `floor(amount × width × height / (1920 × 1080) / effectiveDpr)`, bounded by `maxParticles` and any adaptive budget. CSS dimensions determine density; buffer dimensions determine resolution.

Effective DPR is capped by device DPR, `dprCap`, adaptive quality, and buffer limits: 16,777,216 pixels and 8,192 pixels per side. Large containers may therefore render below DPR 1. These are protective engineering limits, not universal browser allocation guarantees. A single RGBA buffer at the area limit is about 64 MiB; browser/GPU memory can be higher.

With adaptation enabled, an exponential average of frame intervals above 22 ms can lower DPR toward 1.25 and particle count by 25%, at most once per 1.5 seconds. Counts already below 200 are preserved. Frame intervals reflect the display and surrounding page too; disable adaptation on intentionally low-refresh displays or for comparisons. Reductions persist through resize and setters for the instance's lifetime. There is no automatic quality recovery; recreate the instance to reset it.

Motion uses elapsed time clamped to 50 ms: very slow frames slow the simulation rather than causing large jumps. Particle arrays retain capacity across reductions (at most 320,000 bytes for eight arrays at the ceiling) and are released on destruction. [Measurements and limitations](benchmarks/README.md) describe the measured cost and size without promising device-independent FPS.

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
  return <div ref={wrap} className="snow-wrap"><canvas ref={canvas} aria-hidden="true" /></div>;
}
```

Give `.snow-wrap` and its canvas the sizing/overlay CSS from Quick start. Create a fresh instance inside every effect setup.

```vue
<template>
  <div ref="wrap" class="snow-wrap"><canvas ref="canvas" aria-hidden="true" /></div>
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

## Playground and development

```sh
npm ci
npm run demo
# Open http://127.0.0.1:4173
```

The local [playground](examples/index.html) imports the actual built ESM module, with density/size/speed/color controls, pause/resume, reset, and config copying. It works without a bundler or CDN; applying configuration recreates the instance. Its server exposes only the demo assets and built module.

```sh
npm run verify       # lint, types, build, Node tests, publint, attw, installed tarball consumers
npx playwright install chromium firefox webkit
npm run test:browser # Chromium; BROWSERS=chromium,firefox,webkit for all engines
npm run benchmark   # build first; same real-canvas workload before/after
```

Development CI uses Node 22/24/26 and Linux Chromium/Firefox/WebKit. Runtime metadata keeps Node ≥20.19 for import compatibility; Node 20 is EOL and is not a development target. Locally, Chromium 151 and WebKit 26.5 were exercised on Windows. The cached Firefox executable failed to launch on this host; Linux CI supplies its check. Safari/iOS, physical mobile devices, prolonged heap/GPU profiling, and framework runtimes are not covered by these tests. Required browser features are Canvas 2D, animation frames, and modern JavaScript; observers have the fallbacks described above.

The release workflow uses pinned npm 11.16.0 and verifies once before publishing with provenance. Keep the version/release decision separate. There are no runtime dependencies; a 5 KiB ESM gzip regression limit is checked in tests.

## License

MIT
