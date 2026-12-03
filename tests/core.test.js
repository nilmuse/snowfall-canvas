import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultConfig, SnowfallCanvas } from '../dist/index.js';
import { dom } from './fixtures.mjs';

const create = (env, config) =>
  new SnowfallCanvas({ canvas: env.canvas, container: env.container, config });

test('lazy init and repeated calls have one render loop and subscriptions', (t) => {
  const env = dom(t);
  const snow = create(env);
  env.cleanup.push(() => snow.destroy());
  snow.start();
  snow.init();
  snow.start();
  assert.equal(env.observers.length, 1);
  assert.equal(env.document.listeners.get('visibilitychange').size, 1);
  assert.equal(env.frames.size, 1);
  snow.stop();
  snow.stop();
  assert.equal(env.frames.size, 0);
  snow.start();
  assert.equal(env.frames.size, 1);
});

test('hidden start suspends; manual stop while hidden never resumes', (t) => {
  const env = dom(t);
  const snow = create(env);
  env.cleanup.push(() => snow.destroy());
  env.document.visibilityState = 'hidden';
  snow.start();
  assert.equal(env.frames.size, 0);
  env.document.visibilityState = 'visible';
  env.document.emit('visibilitychange');
  assert.equal(env.frames.size, 1);
  env.document.visibilityState = 'hidden';
  env.document.emit('visibilitychange');
  snow.stop();
  env.document.visibilityState = 'visible';
  env.document.emit('visibilitychange');
  assert.equal(env.frames.size, 0);
});

test('destroy cancels render and resize, rejects late callbacks, all methods become no-ops', (t) => {
  const env = dom(t);
  const snow = create(env);
  snow.start();
  snow.requestResize();
  snow.requestResize();
  assert.equal(env.frames.size, 2);
  const late = [...env.frames.values(), env.observers[0].fn];
  snow.destroy();
  snow.destroy();
  const before = [env.canvas.writes.length, env.canvas.clears];
  for (const fn of late) fn(performance.now());
  snow.init();
  snow.start();
  snow.stop();
  snow.requestResize();
  snow.setAmount(NaN);
  snow.setMaxParticles(Infinity);
  assert.equal(env.frames.size, 0);
  assert.equal(env.observers[0].active, false);
  assert.equal(env.document.listeners.get('visibilitychange').size, 0);
  assert.deepEqual([env.canvas.writes.length, env.canvas.clears], before);
  const fresh = create(env);
  fresh.destroy();
  fresh.start();
  assert.equal(env.frames.size, 0);
});

test('instances are independent, including fallback resize listener cleanup', (t) => {
  const env = dom(t, { observer: false });
  const a = create(env);
  const b = create(env);
  a.start();
  b.start();
  assert.equal(env.frames.size, 2);
  assert.equal(env.window.listeners.get('resize').size, 2);
  a.destroy();
  assert.equal(env.frames.size, 1);
  assert.equal(env.window.listeners.get('resize').size, 1);
  b.destroy();
  assert.equal(env.frames.size, 0);
  assert.equal(env.window.listeners.get('resize').size, 0);
});

test('numeric contracts normalize consistently and reject invalid input atomically', (t) => {
  const env = dom(t);
  for (const value of [NaN, Infinity, -Infinity, '3', null, {}, Number.MAX_SAFE_INTEGER + 1]) {
    for (const key of ['amount', 'maxParticles', 'dprCap'])
      assert.throws(() => create(env, { [key]: value }));
  }
  for (const config of [
    { dprCap: 0 },
    { dprCap: -1 },
    { maxParticles: 10001 },
    { color: 2 },
    { adaptivePerformance: 1 },
    { respectReducedMotion: 'false' },
  ])
    assert.throws(() => create(env, config));
  const snow = create(env, { amount: 3.9, maxParticles: 10000.9, dprCap: 0.5 });
  env.cleanup.push(() => snow.destroy());
  snow.init();
  assert.equal(snow.config.amount, 3);
  assert.equal(snow.config.maxParticles, 10000);
  assert.equal(snow.dpr, 0.5);
  for (const [method, value] of [
    ['setAmount', NaN],
    ['setMaxParticles', 10001],
    ['setMaxParticles', Infinity],
  ]) {
    const before = snow.config;
    const positions = snow.posY.slice();
    assert.throws(() => snow[method](value));
    assert.equal(snow.config, before);
    assert.deepEqual(snow.posY, positions);
  }
  snow.setAmount(-4);
  snow.setMaxParticles(-5);
  assert.equal(snow.config.amount, 0);
  assert.equal(snow.config.maxParticles, 0);
  assert.equal(create(env, { amount: undefined }).config.amount, defaultConfig.amount);
  const capped = create(env, { amount: Number.MAX_SAFE_INTEGER, maxParticles: 10000 });
  capped.init();
  assert.equal(capped.particleCount, 10000);
  capped.destroy();
});

test('ranges validate and instance snapshots isolate all input/default ranges', (t) => {
  const env = dom(t);
  for (const key of ['size', 'fallSpeed', 'swingSpeed', 'amplitude']) {
    for (const range of [[], [1], [1, 2, 3], [2, 1], [NaN, 2], [0, Infinity], '12', [0, 1e40]]) {
      assert.throws(() => create(env, { [key]: range }));
    }
    const range = [1, 2];
    const snow = create(env, { [key]: range });
    range[0] = 9;
    assert.deepEqual(snow.config[key], [1, 2]);
    const previous = defaultConfig[key];
    t.after(() => {
      defaultConfig[key] = previous;
    });
    defaultConfig[key] = [3, 4];
    const next = create(env);
    defaultConfig[key][0] = 7;
    assert.deepEqual(snow.config[key], [1, 2]);
    assert.deepEqual(next.config[key], [3, 4]);
    defaultConfig[key] = previous;
    snow.destroy();
    next.destroy();
  }
  for (const key of ['size', 'fallSpeed'])
    assert.throws(() => create(env, { [key]: [-1, 2] }), RangeError);
  const signed = create(env, { swingSpeed: [-100, -30], amplitude: [-5, 5] });
  signed.init();
  signed.update(0.05);
  assert.ok(signed.posX.every(Number.isFinite));
  signed.destroy();
});

test('element lookup accepts selectors and preserves exact ids with priority', (t) => {
  const env = dom(t);
  const ids = new Map([
    ['123:snow', env.canvas],
    ['snow overlay', env.container],
    ['.snow-canvas', env.canvas],
  ]);
  const selectors = new Map([
    ['#snow', env.canvas],
    ['#snow-wrap', env.container],
    ['.snow-overlay .snow-canvas', env.canvas],
    ['.snow-overlay', env.container],
    ['.snow-canvas', env.container],
  ]);
  env.document.getElementById = (id) => ids.get(id) ?? null;
  env.document.querySelector = (selector) => selectors.get(selector) ?? null;
  for (const [canvas, container] of [
    ['123:snow', 'snow overlay'],
    ['#snow', '#snow-wrap'],
    ['.snow-overlay .snow-canvas', '.snow-overlay'],
    ['.snow-canvas', '.snow-overlay'],
  ]) {
    const snow = new SnowfallCanvas({ canvas, container });
    assert.equal(snow.canvas, env.canvas);
    assert.equal(snow.container, env.container);
    snow.destroy();
  }
  assert.throws(
    () => new SnowfallCanvas({ canvas: '.missing', container: '.snow-overlay' }),
    TypeError,
  );
  assert.throws(() => new SnowfallCanvas({ canvas: '#snow', container: '.missing' }), TypeError);
  assert.throws(
    () => new SnowfallCanvas({ canvas: '.snow-overlay', container: '.snow-overlay' }),
    TypeError,
  );
});

test('invalid DOM elements and missing context fail clearly', (t) => {
  const env = dom(t);
  assert.throws(
    () => new SnowfallCanvas({ canvas: env.container, container: env.container }),
    /Canvas/,
  );
  assert.throws(() => new SnowfallCanvas({ canvas: env.canvas, container: {} }), /Container/);
  assert.throws(
    () => new SnowfallCanvas({ canvas: 'missing', container: env.container }),
    /Canvas/,
  );
  env.canvas.getContext = () => null;
  assert.throws(() => create(env), /2D context/);
});

test('no-op resize keeps buffer and particles, coalesces, resets only changed dimension', (t) => {
  const env = dom(t);
  const snow = create(env);
  env.cleanup.push(() => snow.destroy());
  snow.init();
  const positions = snow.posY.slice();
  env.canvas.writes.length = 0;
  snow.requestResize();
  snow.requestResize();
  assert.equal(env.frames.size, 1);
  env.flush();
  assert.deepEqual(env.canvas.writes, []);
  assert.deepEqual(snow.posY, positions);
  env.container.clientWidth += 1;
  snow.requestResize();
  env.flush();
  assert.deepEqual(env.canvas.writes, ['width']);
  snow.start();
  snow.stop();
  const clears = env.canvas.clears;
  snow.requestResize();
  env.flush();
  assert.equal(env.canvas.clears, clears);
});

test('DPR-only change restores transform even with identical physical buffer', (t) => {
  const env = dom(t);
  env.container.clientWidth = 2;
  env.container.clientHeight = 2;
  const snow = create(env, { dprCap: 2 });
  env.cleanup.push(() => snow.destroy());
  snow.init();
  env.canvas.writes.length = 0;
  env.window.devicePixelRatio = 1.1;
  snow.requestResize();
  env.flush();
  assert.deepEqual(env.canvas.writes, []);
  assert.equal(env.canvas.transforms.at(-1)[0], 1.1);
});

test('same resize after adaptation preserves reduced count and positions', (t) => {
  const env = dom(t);
  env.window.devicePixelRatio = 2;
  const snow = create(env, { dprCap: 2 });
  env.cleanup.push(() => snow.destroy());
  snow.init();
  snow.frameTimeAvg = 30;
  snow.maybeAdjustPerformance(2000);
  const count = snow.particleCount;
  const positions = snow.posY.slice();
  snow.requestResize();
  env.flush();
  assert.equal(snow.particleCount, count);
  assert.deepEqual(snow.posY, positions);
});
