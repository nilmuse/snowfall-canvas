# Changelog

## Unreleased

- Preserve the larger foreground circles and size/speed depth variation.
- Make initialization idempotent, start lazy, destruction terminal, and manual stop persistent across automatic pauses.
- Validate configuration and DOM elements, copy input ranges, and reject normalized maxParticles above 10,000.
- Preserve unchanged buffers and particle motion; retain storage across count reductions and scale surviving positions with layout.
- Bound canvas resolution, track DPR, and keep adaptive budgets across resize/setters; allow fixed quality.
- Respect reduced motion dynamically, pause hidden/offscreen/empty instances, and handle context loss/restoration.
- Test real canvases, installed ESM/CJS/type consumers, cleanup, and compressed size; add a local playground and measurements.

The package version remains 3.0.3 pending review and a separately approved release. New safety errors, terminal destruction, and reduced motion behavior are intentional contract clarifications.
