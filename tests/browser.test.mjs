import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { chromium, firefox, webkit } from 'playwright';

const source = readFileSync(new URL('../dist/index.js', import.meta.url), 'utf8');
const browsers = { chromium, firefox, webkit };

for (const name of (process.env.BROWSERS || 'chromium').split(',')) {
  test(`real canvas lifecycle and resize (${name})`, async () => {
    const browser = await browsers[name].launch({
      channel: process.env.BROWSER_CHANNEL || undefined,
    });
    try {
      const page = await browser.newPage({ deviceScaleFactor: 2 });
      const result = await page.evaluate(async (source) => {
        const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
        const { SnowfallCanvas } = await import(url);
        window.SnowfallCanvas = SnowfallCanvas;
        URL.revokeObjectURL(url);
        const container = document.createElement('div');
        container.id = 'snow-wrap';
        container.className = 'snow-overlay';
        container.style.cssText = 'width:100px;height:100px';
        const canvas = document.createElement('canvas');
        canvas.id = 'snow';
        canvas.className = 'snow-canvas';
        container.append(canvas);
        const secondCanvas = document.createElement('canvas');
        secondCanvas.className = 'snow-canvas';
        container.append(secondCanvas);
        document.body.append(container);
        const lookups = [];
        for (const [canvasOption, containerOption] of [
          ['snow', 'snow-wrap'],
          ['#snow', '#snow-wrap'],
          ['.snow-overlay > canvas.snow-canvas', 'div.snow-overlay'],
        ]) {
          const instance = new SnowfallCanvas({ canvas: canvasOption, container: containerOption });
          lookups.push(instance.canvas === canvas && instance.container === container);
          instance.destroy();
        }
        const invalidSelectors = [];
        for (const options of [
          { canvas: '[', container },
          { canvas, container: '[' },
        ]) {
          try {
            new SnowfallCanvas(options);
          } catch (error) {
            invalidSelectors.push(error.name);
          }
        }
        const snow = new SnowfallCanvas({
          canvas: '.snow-canvas',
          container: '.snow-overlay',
          config: { amount: 0 },
        });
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
          lookups,
          invalidSelectors,
          dpr: 1,
        };
      }, source);
      assert.deepEqual(result.before, [255, 0, 0, 255]);
      assert.deepEqual(result.after, result.before);
      assert.equal(result.transform, result.dpr);
      assert.equal(result.resized, Math.floor(120 * result.dpr));
      assert.equal(result.destroyedSize, result.resized);
      assert.equal(result.rejected, true);
      assert.deepEqual(result.lookups, [true, true, true]);
      assert.deepEqual(result.invalidSelectors, ['SyntaxError', 'SyntaxError']);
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
      await page.waitForFunction(() => {
        const canvas = window.snow.canvas;
        return canvas
          .getContext('2d')
          .getImageData(0, 0, canvas.width, canvas.height)
          .data.some((value, index) => index % 4 === 3 && value > 0);
      });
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
