import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { chromium, firefox, webkit } from 'playwright';

const source = readFileSync(new URL('../dist/index.js', import.meta.url), 'utf8');
const browsers = { chromium, firefox, webkit };

for (const name of (process.env.BROWSERS || 'chromium').split(',')) {
  test(`playground uses real renderer and working controls (${name})`, async () => {
    const browser = await browsers[name].launch({
      channel: process.env.BROWSER_CHANNEL || undefined,
    });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const assets = {
        '/': [
          'text/html',
          readFileSync(new URL('../examples/index.html', import.meta.url), 'utf8'),
        ],
        '/examples/demo.js': [
          'text/javascript',
          readFileSync(new URL('../examples/demo.js', import.meta.url), 'utf8'),
        ],
        '/dist/index.js': ['text/javascript', source],
      };
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route('http://snowfall.test/**', (route) => {
        const asset = assets[new URL(route.request().url()).pathname];
        return route.fulfill(asset ? { contentType: asset[0], body: asset[1] } : { status: 404 });
      });
      await page.goto('http://snowfall.test/');
      await page.waitForFunction(() =>
        document.querySelector('#config').textContent.includes('1500'),
      );
      await page.locator('#pause').click();
      assert.equal(await page.locator('#pause').textContent(), 'Resume');
      await page.locator('[name=amount]').fill('2000');
      await page.locator('button[type=submit]').click();
      assert.match(await page.locator('#config').textContent(), /2000/);
      await page.locator('#defaults').click();
      assert.equal(await page.locator('[name=amount]').inputValue(), '1500');
      assert.equal(await page.locator('#pause').textContent(), 'Pause');
      await page.waitForFunction(() => {
        const canvas = document.querySelector('canvas');
        return (
          canvas.width > 300 &&
          canvas
            .getContext('2d')
            .getImageData(0, 0, canvas.width, canvas.height)
            .data.some((value, index) => index % 4 === 3 && value > 0)
        );
      });
      if (process.env.DEMO_SCREENSHOT && name === 'chromium')
        await page.screenshot({ path: process.env.DEMO_SCREENSHOT });
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });
  test(`real canvas lifecycle and resize (${name})`, async () => {
    const browser = await browsers[name].launch({
      channel: process.env.BROWSER_CHANNEL || undefined,
    });
    try {
      const page = await browser.newPage();
      const result = await page.evaluate(async (source) => {
        const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
        const { SnowfallCanvas } = await import(url);
        window.SnowfallCanvas = SnowfallCanvas;
        URL.revokeObjectURL(url);
        const container = document.createElement('div');
        container.style.cssText = 'width:100px;height:100px';
        const canvas = document.createElement('canvas');
        container.append(canvas);
        document.body.append(container);
        const snow = new SnowfallCanvas({ canvas, container, config: { amount: 0 } });
        snow.init();
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#f00';
        ctx.fillRect(5, 5, 1, 1);
        const before = [...ctx.getImageData(5, 5, 1, 1).data];
        snow.requestResize();
        await new Promise(requestAnimationFrame);
        const after = [...ctx.getImageData(5, 5, 1, 1).data];
        container.style.width = '120px';
        snow.requestResize();
        await new Promise(requestAnimationFrame);
        const transform = ctx.getTransform().a;
        const resized = canvas.width;
        container.style.width = '150px';
        snow.requestResize();
        snow.destroy();
        await new Promise(requestAnimationFrame);
        const destroyedSize = canvas.width;
        let rejected = false;
        try {
          new SnowfallCanvas({ canvas: container, container });
        } catch {
          rejected = true;
        }
        const iframe = document.createElement('iframe');
        const loaded = new Promise((resolve) => {
          iframe.onload = resolve;
        });
        iframe.srcdoc = '<div><canvas></canvas></div>';
        document.body.append(iframe);
        await loaded;
        const foreign = new SnowfallCanvas({
          canvas: iframe.contentDocument.querySelector('canvas'),
          container: iframe.contentDocument.querySelector('div'),
        });
        foreign.start();
        foreign.destroy();
        iframe.remove();
        return {
          before,
          after,
          transform,
          resized,
          destroyedSize,
          rejected,
          dpr: Math.min(devicePixelRatio, 2),
        };
      }, source);
      assert.deepEqual(result.before, [255, 0, 0, 255]);
      assert.deepEqual(result.after, result.before);
      assert.equal(result.transform, result.dpr);
      assert.equal(result.resized, Math.floor(120 * result.dpr));
      assert.equal(result.destroyedSize, result.resized);
      assert.equal(result.rejected, true);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      assert.equal(
        await page.evaluate(() => {
          const container = document.createElement('div');
          container.style.cssText = 'position:fixed;top:0;width:300px;height:300px';
          const canvas = document.createElement('canvas');
          container.append(canvas);
          document.body.append(container);
          window.snow = new window.SnowfallCanvas({ canvas, container });
          window.snow.start();
          return window.snow.running;
        }),
        false,
      );
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.waitForFunction(() => window.snow.running);
      const contextLoss = await page.evaluate(() => {
        const event = new Event('contextlost', { cancelable: true });
        const dispatched = window.snow.canvas.dispatchEvent(event);
        const paused = !window.snow.running;
        window.snow.canvas.dispatchEvent(new Event('contextrestored'));
        return { dispatched, paused, defaultPrevented: event.defaultPrevented };
      });
      assert.deepEqual(contextLoss, { dispatched: true, paused: true, defaultPrevented: false });
      await page.evaluate(() => {
        window.snow.container.style.top = '2000px';
      });
      await page.waitForFunction(() => !window.snow.running);
      await page.evaluate(() => {
        window.snow.stop();
        window.snow.container.style.top = '0';
      });
      await page.waitForFunction(() => window.snow.inViewport);
      assert.equal(await page.evaluate(() => window.snow.running), false);
      await page.evaluate(() => {
        window.snow.destroy();
      });
    } finally {
      await browser.close();
    }
  });
}
