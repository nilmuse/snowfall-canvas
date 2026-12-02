import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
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
});

test('public ESM API exports SnowfallCanvas and defaultConfig', async () => {
  const mod = await import('../dist/index.js');

  assert.equal(typeof mod.SnowfallCanvas, 'function');
  assert.equal(typeof mod.defaultConfig, 'object');
});

test('public CJS API can be imported', async () => {
  const mod = await import('../dist/index.cjs');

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

  const snow = new SnowfallCanvas({
    canvas,
    container,
    config: { amount: 30, maxParticles: 3, size: [1, 4] },
  });

  try {
    snow.init();
    snow.start();

    assert.deepEqual(rects, [1]);
    assert.equal(circles.length, 2);
    assert.ok(circles[0] < circles[1]);
  } finally {
    snow.destroy();
    Math.random = originalRandom;
  }
});
