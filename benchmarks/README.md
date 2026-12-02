# Rendering measurements

These are CPU submission timings on a real Canvas 2D, not GPU completion time or an FPS guarantee. Headless desktop results do not predict phone behavior.

Run `npm run build` then `npm run benchmark` with the same Playwright/browser, machine, power settings, and workload. `BROWSER_CHANNEL=chrome` can select installed Chrome instead of cached Chromium. The script uses a seeded particle scene, fixed counts, a 60-frame warmup, and 180 samples separated by animation frames. It calls clear/update/draw directly, bypassing adaptive timing to compare the renderer. Internal fields used here are not public API. Each scenario gets a fresh instance; sizes exclude source maps and use Node's default gzip/Brotli settings.

Windows, Node 24.22.3, headless Chromium 151.0.7922.34, 2026-12-02. One run per revision: baseline `570ac35` versus the implemented engine in `b100028`. The coarse ~0.1 ms timer resolution and run-to-run variation limit conclusions.

| CSS size / requested DPR / particles | Before p50/p95 ms | After p50/p95 ms | After effective DPR |
| --- | --- | --- | --- |
| 1920×1080 / 1 / 1500 | 0.2 / 0.3 | 0.2 / 0.3 | 1 |
| 1920×1080 / 2 / 2500 | 0.3 / 0.4 | 0.3 / 0.4 | 2 |
| 3840×2160 / 2 / 2500 | 0.3 / 0.4 | 0.3 / 0.4 | 1.4222 |
| 1920×1080 / 1 / 10000 | 1.1 / 1.3 | 1.2 / 1.3 | 1 |

The 4K scenario now uses a 5461×3072 buffer rather than 7680×4320: about 64 MiB versus 126.6 MiB for one RGBA buffer. This is a buffer dimension calculation, not measured total GPU memory. Other scenarios retain the same buffer dimensions. No general speedup is claimed; stress-case p50 changed by one timer step while p95 stayed the same.

| ESM artifact, bytes | Before | After |
| --- | --- | --- |
| Raw | 10083 | 16018 |
| gzip | 2943 | 4389 |
| Brotli | 2605 | 3857 |

Growth pays for validation, lifecycle cleanup, pause causes, bounded buffers, and persistent quality. Runtime dependencies remain zero. CI rejects ESM gzip above 5120 bytes; this budget is a regression guard, not a target for feature growth.

The existing 2048-entry sine table was compared separately against `Math.sin`: five alternating warmed passes of one million normalized phases in [-2π,2π], median 9.6 ms versus 15.5 ms, maximum absolute error about 1.2e-6. It stays because the smaller intrinsic was slower in this isolated browser workload. This does not imply the same improvement for full rendering or other engines. No renderer batching/sprites/refactor was justified by these measurements.

Behavior tests additionally check persistent adaptive budgets, capacity reuse, zero-size/count suspension, context loss, and observer cleanup. Thirty simulated mount/unmount cycles leave no scheduled frames/listeners/observers. These are deterministic resource checks, not a long-run heap leak proof. Full GPU/compositor cost, physical mobile performance, display refresh variation, long runs, and actual browser context-loss recovery remain future profiling work.
