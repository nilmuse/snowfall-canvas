import { readFileSync } from 'node:fs';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { chromium } from 'playwright';

// CPU submission time on a real Canvas 2D; excludes compositor/GPU completion.
const source = readFileSync(new URL('../dist/index.js', import.meta.url), 'utf8');
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const results = await page.evaluate(async (source) => {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const { SnowfallCanvas } = await import(url);
    URL.revokeObjectURL(url);
    const results = [];
    for (const [width, height, dpr, count] of [
      [1920, 1080, 1, 1500],
      [1920, 1080, 2, 2500],
      [3840, 2160, 2, 2500],
      [1920, 1080, 1, 10000],
    ]) {
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: dpr });
      let seed = 1;
      const random = Math.random;
      Math.random = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      const container = document.createElement('div');
      container.style.cssText = `position:fixed;width:${width}px;height:${height}px`;
      const canvas = document.createElement('canvas');
      container.append(canvas);
      document.body.append(container);
      const snow = new SnowfallCanvas({
        canvas,
        container,
        config: { amount: (count * 1920 * 1080 * dpr) / (width * height), maxParticles: count },
      });
      snow.init();
      Math.random = random;
      const samples = [];
      for (let i = 0; i < 240; i += 1) {
        await new Promise(requestAnimationFrame);
        const start = performance.now();
        snow.clear();
        snow.update(1 / 60);
        snow.draw();
        const duration = performance.now() - start;
        if (i >= 60) samples.push(duration);
      }
      samples.sort((a, b) => a - b);
      results.push({
        width,
        height,
        requestedDpr: dpr,
        effectiveDpr: snow.dpr,
        count: snow.particleCount,
        buffer: [canvas.width, canvas.height],
        p50: samples[89],
        p95: samples[170],
      });
      snow.destroy();
      container.remove();
    }
    return results;
  }, source);
  console.log(
    JSON.stringify(
      {
        browser: browser.version(),
        node: process.version,
        size: {
          raw: Buffer.byteLength(source),
          gzip: gzipSync(source).length,
          brotli: brotliCompressSync(source).length,
        },
        results,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
