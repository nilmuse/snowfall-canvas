import assert from 'node:assert/strict';
import test from 'node:test';
import { SnowfallCanvas } from '../dist/index.js';
import { dom } from './fixtures.mjs';

const create = (env, config) => {
  const snow = new SnowfallCanvas({ canvas: env.canvas, container: env.container, config });
  env.cleanup.push(() => snow.destroy());
  return snow;
};

test('default DPR cap preserves buffer size and density across display DPRs', (t) => {
  const env = dom(t);
  for (const dpr of [1, 1.25, 2, 3]) {
    env.window.devicePixelRatio = dpr;
    const snow = create(env);
    snow.init();
    assert.deepEqual(
      [snow.dpr, env.canvas.width, env.canvas.height, snow.particleCount],
      [1, 1920, 1080, 1500],
    );
    snow.destroy();
  }
});

test('adaptive budget persists through actual resize and setters, without reseeding', (t) => {
  const env = dom(t);
  env.window.devicePixelRatio = 2;
  const snow = create(env, { dprCap: 2 });
  snow.init();
  const positions = snow.posY.slice();
  snow.frameTimeAvg = 30;
  snow.maybeAdjustPerformance(2000);
  const budget = snow.particleCount;
  assert.ok(budget < 750);
  assert.deepEqual(snow.posY.slice(0, budget), positions.slice(0, budget));
  env.container.clientWidth *= 2;
  snow.requestResize();
  env.flush();
  snow.setAmount(10000);
  snow.setMaxParticles(10000);
  assert.ok(snow.particleCount <= budget);
  const before = snow.particleCount;
  snow.maybeAdjustPerformance(2100);
  assert.equal(snow.particleCount, before);
});

test('adaptation can be disabled and never raises a small count or DPR', (t) => {
  const env = dom(t);
  const disabled = create(env, { adaptivePerformance: false });
  disabled.init();
  disabled.frameTimeAvg = 30;
  disabled.maybeAdjustPerformance(2000);
  assert.equal(disabled.particleCount, 1500);
  const small = create(env, { amount: 10, dprCap: 0.5 });
  small.init();
  small.frameTimeAvg = 30;
  small.maybeAdjustPerformance(2000);
  assert.equal(small.particleCount, 20);
  assert.equal(small.dpr, 0.5);
});

test('adaptation never grows a small count when reducing DPR', (t) => {
  const env = dom(t);
  env.window.devicePixelRatio = 2;
  const snow = create(env, { amount: 100, dprCap: 2 });
  snow.init();
  assert.equal(snow.particleCount, 50);
  const positions = snow.posY.slice();
  snow.frameTimeAvg = 30;
  snow.maybeAdjustPerformance(2000);
  assert.equal(snow.dpr, 1.25);
  assert.equal(snow.particleCount, 50);
  assert.deepEqual(snow.posY, positions);
  env.container.clientWidth += 100;
  snow.requestResize();
  env.flush();
  snow.setAmount(100);
  assert.equal(snow.particleCount, 50);
});

test('initial 0x0 at DPR 1 sets a 1x1 buffer and keeps rendering suspended', (t) => {
  const env = dom(t);
  env.container.clientWidth = 0;
  env.container.clientHeight = 0;
  const snow = create(env);
  snow.start();
  assert.deepEqual([env.canvas.width, env.canvas.height], [1, 1]);
  assert.equal(snow.particleCount, 0);
  assert.equal(env.frames.size, 0);
  env.canvas.writes.length = 0;
  snow.requestResize();
  env.flush();
  assert.deepEqual(env.canvas.writes, []);
  assert.equal(env.frames.size, 0);
  env.container.clientWidth = 1920;
  env.container.clientHeight = 1080;
  snow.requestResize();
  env.flush();
  assert.equal(env.frames.size, 1);
});

test('context loss does not cancel the browser restoration attempt', (t) => {
  const env = dom(t);
  const snow = create(env);
  snow.start();
  const event = new Event('contextlost', { cancelable: true });
  env.canvas.emit('contextlost', event);
  assert.equal(event.defaultPrevented, false);
  assert.equal(snow.running, false);
  assert.equal(env.frames.size, 0);
});

test('particle capacity is reused and surviving positions scale with resize', (t) => {
  const env = dom(t);
  const snow = create(env);
  snow.init();
  const array = snow.posY;
  const y = snow.posY[0];
  const x = snow.originX[0];
  snow.setMaxParticles(500);
  assert.equal(snow.posY, array);
  assert.equal(snow.posY[0], y);
  snow.setMaxParticles(1500);
  assert.equal(snow.posY, array);
  assert.equal(snow.posY[0], y);
  env.container.clientWidth *= 2;
  env.container.clientHeight *= 2;
  snow.requestResize();
  env.flush();
  assert.equal(snow.posY[0], Math.fround(y * 2));
  assert.equal(snow.originX[0], Math.fround(x * 2));
  snow.destroy();
  assert.equal(snow.posY.length, 0);
});

test('zero dimensions and zero count suspend without losing intent; manual stop wins', (t) => {
  const env = dom(t);
  env.container.clientHeight = 0;
  const snow = create(env);
  snow.start();
  assert.equal(env.frames.size, 0);
  assert.equal(snow.particleCount, 0);
  assert.equal(env.canvas.height, 1);
  env.container.clientHeight = 1080;
  snow.requestResize();
  env.flush();
  assert.equal(env.frames.size, 1);
  const clears = env.canvas.clears;
  snow.setAmount(0);
  assert.equal(env.frames.size, 0);
  assert.equal(env.canvas.clears, clears + 1);
  snow.setAmount(1500);
  assert.equal(env.frames.size, 1);
  snow.setMaxParticles(0);
  snow.stop();
  snow.setMaxParticles(2500);
  assert.equal(env.frames.size, 0);
});

test('physical buffer guards include huge, narrow and high-DPR containers', (t) => {
  const env = dom(t);
  env.window.devicePixelRatio = 8;
  const snow = create(env, { amount: Number.MAX_SAFE_INTEGER, maxParticles: 10000, dprCap: 2 });
  for (const [width, height] of [
    [3840, 2160],
    [1e8, 1],
    [1, 1e8],
    [1e8, 1e8],
  ]) {
    env.container.clientWidth = width;
    env.container.clientHeight = height;
    snow.requestResize();
    env.flush();
    assert.ok(env.canvas.width <= 8192);
    assert.ok(env.canvas.height <= 8192);
    assert.ok(env.canvas.width * env.canvas.height <= 16 * 1024 * 1024);
    assert.ok(snow.particleCount <= 10000);
    assert.ok(Number.isFinite(snow.dpr) && snow.dpr > 0);
  }
});

test('DPR query is rearmed and all event listeners are removed on destroy', (t) => {
  const env = dom(t);
  const queries = [];
  env.window.matchMedia = () => {
    const query = {
      addEventListener: (_type, fn) => {
        query.fn = fn;
      },
      removeEventListener: () => {
        query.fn = null;
      },
    };
    queries.push(query);
    return query;
  };
  const snow = create(env, { dprCap: 2 });
  snow.start();
  env.window.devicePixelRatio = 1.5;
  queries[0].fn();
  env.flush();
  assert.equal(snow.dpr, 1.5);
  assert.equal(queries[0].fn, null);
  env.canvas.emit('contextlost');
  assert.equal(env.frames.size, 0);
  env.canvas.emit('contextrestored');
  assert.equal(env.frames.size, 1);
  env.canvas.emit('contextlost');
  snow.stop();
  env.canvas.emit('contextrestored');
  assert.equal(env.frames.size, 0);
  snow.destroy();
  assert.equal(queries.at(-1).fn, null);
  assert.equal(env.canvas.listeners.get('contextlost').size, 0);
  assert.equal(env.canvas.listeners.get('contextrestored').size, 0);
});
