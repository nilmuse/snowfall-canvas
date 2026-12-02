import assert from 'node:assert/strict';
import test from 'node:test';
import { SnowfallCanvas } from '../dist/index.js';
import { dom } from './fixtures.mjs';

test('reduced motion changes combine with visibility and manual stop, with cleanup', (t) => {
  const env = dom(t);
  const queries = [];
  env.window.matchMedia = (media) => {
    const query = {
      media,
      matches: media.includes('reduced-motion'),
      addEventListener: (_event, fn) => {
        query.fn = fn;
      },
      removeEventListener: () => {
        query.fn = null;
      },
    };
    queries.push(query);
    return query;
  };
  const snow = new SnowfallCanvas({ canvas: env.canvas, container: env.container });
  env.cleanup.push(() => snow.destroy());
  snow.start();
  const motion = queries.find((query) => query.media.includes('reduced-motion'));
  assert.equal(env.frames.size, 0);
  motion.matches = false;
  motion.fn();
  assert.equal(env.frames.size, 1);
  motion.matches = true;
  motion.fn();
  assert.equal(env.frames.size, 0);
  snow.stop();
  motion.matches = false;
  motion.fn();
  assert.equal(env.frames.size, 0);
  snow.destroy();
  assert.ok(queries.every((query) => query.fn === null));
  const explicit = new SnowfallCanvas({
    canvas: env.canvas,
    container: env.container,
    config: { respectReducedMotion: false },
  });
  explicit.start();
  assert.equal(env.frames.size, 1);
  explicit.destroy();
});

test('offscreen pause never overrides manual stop; repeated mount/unmount leaves no work', (t) => {
  const env = dom(t);
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'IntersectionObserver');
  const observers = [];
  globalThis.IntersectionObserver = class {
    constructor(fn) {
      this.fn = fn;
      observers.push(this);
    }
    observe() {
      this.active = true;
    }
    disconnect() {
      this.active = false;
    }
  };
  env.cleanup.push(() => {
    if (previous) Object.defineProperty(globalThis, 'IntersectionObserver', previous);
    else delete globalThis.IntersectionObserver;
  });
  for (let i = 0; i < 30; i += 1) {
    const snow = new SnowfallCanvas({ canvas: env.canvas, container: env.container });
    snow.start();
    const observer = observers.at(-1);
    observer.fn([{ isIntersecting: false }]);
    assert.equal(env.frames.size, 0);
    observer.fn([{ isIntersecting: true }]);
    assert.equal(env.frames.size, 1);
    observer.fn([{ isIntersecting: false }]);
    snow.stop();
    observer.fn([{ isIntersecting: true }]);
    assert.equal(env.frames.size, 0);
    snow.destroy();
    observer.fn([{ isIntersecting: true }]);
    assert.equal(snow.posY.length, 0);
  }
  assert.equal(env.frames.size, 0);
  assert.ok(observers.every((observer) => !observer.active));
  assert.ok(env.observers.every((observer) => !observer.active));
  for (const target of [env.window, env.document, env.canvas]) {
    assert.ok([...target.listeners.values()].every((set) => set.size === 0));
  }
});
