import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { dom } from './fixtures.mjs';

const expectedArtifacts = [
  'dist/index.js',
  'dist/index.cjs',
  'dist/index.d.ts',
  'dist/index.d.cts',
];

test('dist artifacts exist', () => {
  for (const artifact of expectedArtifacts) {
    assert.equal(existsSync(artifact), true, `${artifact} should exist`);
  }
  assert.ok(
    gzipSync(readFileSync('dist/index.js')).length <= 5120,
    'ESM gzip must stay within 5 KiB',
  );
});

test('public ESM API exports SnowfallCanvas and defaultConfig', async () => {
  const mod = await import('../dist/index.js');

  assert.equal(typeof mod.SnowfallCanvas, 'function');
  assert.equal(typeof mod.defaultConfig, 'object');
});

test('public CJS API supports actual require without DOM', () => {
  const mod = createRequire(import.meta.url)('../dist/index.cjs');

  assert.equal(typeof mod.SnowfallCanvas, 'function');
  assert.equal(typeof mod.defaultConfig, 'object');
});

test('renders large foreground particles as circles without discrete opacity layers', async (t) => {
  const { SnowfallCanvas } = await import('../dist/index.js');
  const originalRandom = Math.random;
  const depths = [0, 0.5, 0.99];
  let randomCall = 0;
  const rects = [];
  const circles = [];
  const ctx = {
    setTransform() {},
    clearRect() {},
    beginPath() {},
    moveTo() {},
    fill() {},
    fillRect(_x, _y, width) {
      rects.push(width);
    },
    arc(_x, _y, radius) {
      circles.push(radius);
    },
  };
  const env = dom(t);
  env.canvas.ctx = ctx;
  const { canvas, container } = env;

  Math.random = () => {
    const call = randomCall;

    randomCall += 1;

    return call % 7 === 0 ? (depths[Math.floor(call / 7)] ?? 0.5) : 0.5;
  };

  let snow;
  try {
    snow = new SnowfallCanvas({
      canvas,
      container,
      config: { amount: 30, maxParticles: 3, size: [1, 4] },
    });
    snow.init();
    snow.start();

    assert.deepEqual(rects, [1]);
    assert.equal(circles.length, 2);
    assert.ok(circles[0] < circles[1]);
  } finally {
    snow?.destroy();
    Math.random = originalRandom;
  }
});
