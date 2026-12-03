export type Range = readonly [min: number, max: number];

export interface SnowConfig {
  amount: number;
  size: Range;
  swingSpeed: Range;
  fallSpeed: Range;
  amplitude: Range;
  color: string;
  dprCap: number;
  maxParticles: number;
  adaptivePerformance?: boolean;
  respectReducedMotion?: boolean;
}

export type SnowConfigInput = Partial<SnowConfig>;

export interface SnowfallCanvasOptions {
  canvas: HTMLCanvasElement | string;
  container: HTMLElement | string;
  config?: SnowConfigInput;
}

export const defaultConfig: SnowConfig = {
  amount: 1500,
  maxParticles: 2500,
  size: [0.6, 3],
  swingSpeed: [0.2, 0.8],
  fallSpeed: [40, 80],
  amplitude: [20, 45],
  color: 'rgb(225,225,225)',
  dprCap: 1,
  adaptivePerformance: true,
  respectReducedMotion: true,
};

const rand = (min: number, max: number): number => Math.random() * (max - min) + min;

const BASE_WIDTH = 1920;
const BASE_HEIGHT = 1080;
const TWO_PI = Math.PI * 2;
const SIN_TABLE_SIZE = 2048;
const SIN_TABLE = new Float32Array(SIN_TABLE_SIZE);
const CIRCLE_SIZE_THRESHOLD = 2;
const MAX_PARTICLES = 10000;
const MAX_BUFFER_PIXELS = 16 * 1024 * 1024;
const MAX_BUFFER_SIDE = 8192;

for (let i = 0; i < SIN_TABLE_SIZE; i += 1) {
  SIN_TABLE[i] = Math.sin((i / SIN_TABLE_SIZE) * TWO_PI);
}

const interpolateRange = ([min, max]: Range, factor: number): number => min + (max - min) * factor;

const finiteNumber = (value: number, name: string): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
  if (Math.abs(value) > Number.MAX_SAFE_INTEGER) {
    throw new RangeError(`${name} exceeds safe numeric limits`);
  }
  return value;
};

const normalizeCount = (value: number, name: string): number => {
  const count = Math.max(0, Math.floor(finiteNumber(value, name)));
  if (name === 'maxParticles' && count > MAX_PARTICLES) {
    throw new RangeError(`maxParticles must not exceed ${MAX_PARTICLES}`);
  }
  return count;
};

const normalizeConfig = (input: SnowConfigInput = {}): SnowConfig => {
  const config = { ...defaultConfig };
  for (const key of Object.keys(defaultConfig) as (keyof SnowConfig)[]) {
    const value = input[key];
    if (value !== undefined) Object.assign(config, { [key]: value });
  }
  config.amount = normalizeCount(config.amount, 'amount');
  config.maxParticles = normalizeCount(config.maxParticles, 'maxParticles');
  if (finiteNumber(config.dprCap, 'dprCap') <= 0) throw new RangeError('dprCap must be > 0');
  if (typeof config.color !== 'string') throw new TypeError('color must be a string');
  for (const key of ['adaptivePerformance', 'respectReducedMotion'] as const) {
    if (typeof config[key] !== 'boolean') throw new TypeError(`${key} must be boolean`);
  }
  for (const key of ['size', 'swingSpeed', 'fallSpeed', 'amplitude'] as const) {
    const range = config[key];
    if (!Array.isArray(range) || range.length !== 2) {
      throw new TypeError(`${key} must contain exactly two numbers`);
    }
    const min = finiteNumber(range[0], key);
    const max = finiteNumber(range[1], key);
    if (
      min > max ||
      max - min > Number.MAX_SAFE_INTEGER ||
      ((key === 'size' || key === 'fallSpeed') && min < 0)
    ) {
      throw new RangeError(`Invalid ${key} range`);
    }
    config[key] = [min, max];
  }
  return config;
};

const resolveElement = <T extends HTMLElement>(element: T | string, kind: string): T => {
  const el =
    typeof element === 'string'
      ? (document.getElementById(element) ?? document.querySelector(element))
      : element;
  const view = el?.ownerDocument?.defaultView;
  const Constructor = kind === 'Canvas' ? view?.HTMLCanvasElement : view?.HTMLElement;
  if (!Constructor || !(el instanceof Constructor)) {
    throw new TypeError(`${kind} must be a ${kind === 'Canvas' ? 'canvas' : 'HTML'} element`);
  }
  return el as T;
};

export class SnowfallCanvas {
  private canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  private readonly container: HTMLElement;

  private running = false;
  private wantsToRun = false;
  private initialized = false;
  private destroyed = false;
  private rafId: number | null = null;
  private lastTime = 0;

  private width = 0;
  private height = 0;
  private dpr = 1;

  private resizeObserver: ResizeObserver | null = null;
  private resizeRafId: number | null = null;
  private fallbackResizeAttached = false;

  private particleCount = 0;
  private posX: Float32Array = new Float32Array(0);
  private posY: Float32Array = new Float32Array(0);
  private originX: Float32Array = new Float32Array(0);
  private dx: Float32Array = new Float32Array(0);
  private size: Float32Array = new Float32Array(0);
  private amplitude: Float32Array = new Float32Array(0);
  private velX: Float32Array = new Float32Array(0);
  private velY: Float32Array = new Float32Array(0);

  private visibilityHandlerAttached = false;
  private frameTimeAvg = 16;
  private nextAdjustmentTime = 0;
  private dprOverride: number | null = null;
  private particleBudget: number | null = null;
  private dprQuery: MediaQueryList | null = null;
  private contextLost = false;
  private motionQuery: MediaQueryList | null = null;
  private intersectionObserver: IntersectionObserver | null = null;
  private inViewport = true;

  private config: SnowConfig;

  constructor(options: SnowfallCanvasOptions) {
    this.canvas = resolveElement<HTMLCanvasElement>(options.canvas, 'Canvas');
    this.container = resolveElement<HTMLElement>(options.container, 'Container');

    const ctx = this.canvas.getContext('2d');

    if (!ctx) throw new Error('2D context is not supported');

    this.ctx = ctx;
    this.config = normalizeConfig(options.config);
  }

  init(): void {
    if (this.destroyed || this.initialized) return;
    this.initialized = true;
    this.resizeToContainer();
    this.setupResizeWatcher();
    this.setupVisibilityWatcher();
    this.setupDprWatcher();
    if (this.config.respectReducedMotion) {
      this.motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
      this.motionQuery?.addEventListener('change', this.handleVisibilityChange);
    }
    if (typeof IntersectionObserver !== 'undefined') {
      this.intersectionObserver = new IntersectionObserver((entries) => {
        if (this.destroyed) return;
        this.inViewport = entries[entries.length - 1]?.isIntersecting ?? true;
        this.syncRunning();
      });
      this.intersectionObserver.observe(this.container);
    }
    this.canvas.addEventListener('contextlost', this.handleContextLost);
    this.canvas.addEventListener('contextrestored', this.handleContextRestored);
  }

  start(): void {
    if (this.destroyed) return;
    this.init();
    this.wantsToRun = true;
    this.syncRunning();
  }

  private syncRunning(): void {
    if (this.destroyed) return;
    const shouldRun =
      this.wantsToRun &&
      !this.contextLost &&
      !this.motionQuery?.matches &&
      this.inViewport &&
      this.width > 0 &&
      this.height > 0 &&
      this.particleCount > 0 &&
      document.visibilityState !== 'hidden';
    if (!shouldRun) this.pause();
    else if (!this.running) {
      this.running = true;
      this.frameTimeAvg = 16;
      this.lastTime = performance.now();
      this.nextAdjustmentTime = this.lastTime + 1500;
      this.loop(this.lastTime);
    }
  }

  stop(): void {
    if (this.destroyed) return;
    this.wantsToRun = false;
    this.pause();
  }

  private pause(): void {
    this.running = false;

    if (this.rafId !== null) cancelAnimationFrame(this.rafId);

    this.rafId = null;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.stop();
    this.destroyed = true;
    if (this.resizeRafId !== null) cancelAnimationFrame(this.resizeRafId);
    this.resizeRafId = null;
    this.dprQuery?.removeEventListener('change', this.handleDprChange);
    this.dprQuery = null;
    this.motionQuery?.removeEventListener('change', this.handleVisibilityChange);
    this.motionQuery = null;
    this.intersectionObserver?.disconnect();
    this.intersectionObserver = null;
    this.canvas.removeEventListener('contextlost', this.handleContextLost);
    this.canvas.removeEventListener('contextrestored', this.handleContextRestored);

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    if (this.fallbackResizeAttached) {
      window.removeEventListener('resize', this.queueResize);

      this.fallbackResizeAttached = false;
    }

    if (this.visibilityHandlerAttached) {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);

      this.visibilityHandlerAttached = false;
    }
    this.setParticleCount(0);
    for (const key of [
      'posX',
      'posY',
      'originX',
      'dx',
      'size',
      'amplitude',
      'velX',
      'velY',
    ] as const) {
      this[key] = new Float32Array(0);
    }
  }

  setAmount(amount: number): void {
    if (this.destroyed) return;
    const next = normalizeCount(amount, 'amount');

    this.config = { ...this.config, amount: next };

    const count = this.getDensityAdjustedCount(this.width, this.height);

    this.setParticleCount(count);
    this.syncRunning();
  }

  setMaxParticles(max: number): void {
    if (this.destroyed) return;
    const capped = normalizeCount(max, 'maxParticles');

    this.config = { ...this.config, maxParticles: capped };

    const count = this.getDensityAdjustedCount(this.width, this.height);

    this.setParticleCount(count);
    this.syncRunning();
  }

  requestResize(): void {
    this.queueResize();
  }

  private loop = (t: number): void => {
    if (this.destroyed || !this.running) return;

    const frameMs = t - this.lastTime;
    const dt = Math.min(0.05, frameMs / 1000);

    this.lastTime = t;
    this.frameTimeAvg = this.frameTimeAvg * 0.9 + frameMs * 0.1;

    this.clear();
    this.update(dt);
    this.draw();
    this.maybeAdjustPerformance(t);

    if (this.running) this.rafId = requestAnimationFrame(this.loop);
  };

  private setParticleCount(count: number): void {
    const previousCount = this.particleCount;
    this.particleCount = count;
    if (count > this.posX.length) {
      for (const key of [
        'posX',
        'posY',
        'originX',
        'dx',
        'size',
        'amplitude',
        'velX',
        'velY',
      ] as const) {
        const next = new Float32Array(count);
        next.set(this[key]);
        this[key] = next;
      }
    }

    for (let i = previousCount; i < count; i += 1) {
      this.seedParticle(i);
    }
    if (count === 0 && previousCount > 0 && !this.destroyed) this.clear();
  }

  private seedParticle(i: number): void {
    const depth = Math.random();
    const fallDepth = depth * 0.75 + Math.random() * 0.25;

    this.originX[i] = rand(0, this.width);
    this.posX[i] = this.originX[i];
    this.posY[i] = rand(0, this.height);
    this.dx[i] = rand(0, TWO_PI);
    this.velX[i] = rand(this.config.swingSpeed[0], this.config.swingSpeed[1]);
    this.velY[i] = interpolateRange(this.config.fallSpeed, fallDepth);
    this.size[i] = interpolateRange(this.config.size, depth);
    this.amplitude[i] = rand(this.config.amplitude[0], this.config.amplitude[1]);
  }

  private resetTop(i: number): void {
    this.posY[i] = -this.size[i];

    const x = rand(0, this.width);

    this.posX[i] = x;
    this.originX[i] = x;
    this.dx[i] = rand(0, TWO_PI);
  }

  private update(dt: number): void {
    const { particleCount } = this;
    const height = this.height;
    const posX = this.posX;
    const posY = this.posY;
    const originX = this.originX;
    const dx = this.dx;
    const velX = this.velX;
    const velY = this.velY;
    const amp = this.amplitude;
    const size = this.size;

    for (let i = 0; i < particleCount; i += 1) {
      posY[i] += velY[i] * dt;
      dx[i] += velX[i] * dt;

      dx[i] %= TWO_PI;

      posX[i] = originX[i] + amp[i] * this.fastSin(dx[i]);

      if (posY[i] - size[i] > height) {
        this.resetTop(i);
      }
    }
  }

  private draw(): void {
    const { particleCount } = this;
    const ctx = this.ctx;
    const posX = this.posX;
    const posY = this.posY;
    const size = this.size;
    let hasCircles = false;

    ctx.fillStyle = this.config.color;
    ctx.beginPath();

    for (let i = 0; i < particleCount; i += 1) {
      const particleSize = size[i];

      if (particleSize <= CIRCLE_SIZE_THRESHOLD) {
        ctx.fillRect(posX[i], posY[i], particleSize, particleSize);

        continue;
      }

      const radius = particleSize / 2;

      ctx.moveTo(posX[i] + particleSize, posY[i] + radius);
      ctx.arc(posX[i] + radius, posY[i] + radius, radius, 0, TWO_PI);
      hasCircles = true;
    }

    if (hasCircles) ctx.fill();
  }

  private clear(): void {
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  private setupResizeWatcher(): void {
    if (typeof ResizeObserver !== 'undefined') {
      if (this.resizeObserver) return;

      this.resizeObserver = new ResizeObserver(() => this.queueResize());
      this.resizeObserver.observe(this.container);
    }

    if (!this.fallbackResizeAttached) {
      window.addEventListener('resize', this.queueResize, { passive: true });

      this.fallbackResizeAttached = true;
    }
  }

  private setupVisibilityWatcher(): void {
    if (typeof document === 'undefined' || this.visibilityHandlerAttached) return;

    document.addEventListener('visibilitychange', this.handleVisibilityChange, { passive: true });

    this.visibilityHandlerAttached = true;
  }

  private fastSin(x: number): number {
    const norm = x < 0 ? x + TWO_PI : x;
    const scaled = norm * (SIN_TABLE_SIZE / TWO_PI);
    const idx = scaled | 0;
    const next = (idx + 1) & (SIN_TABLE_SIZE - 1);
    const frac = scaled - idx;
    const a = SIN_TABLE[idx & (SIN_TABLE_SIZE - 1)];
    const b = SIN_TABLE[next];

    return a + (b - a) * frac;
  }

  private handleVisibilityChange = (): void => {
    this.syncRunning();
  };

  private handleContextLost = (): void => {
    if (this.destroyed) return;
    // Canceling contextlost prevents the browser from restoring a 2D context.
    this.contextLost = true;
    this.syncRunning();
  };

  private handleContextRestored = (): void => {
    if (this.destroyed) return;
    this.contextLost = false;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.fillStyle = this.config.color;
    this.syncRunning();
  };

  private setupDprWatcher(): void {
    this.dprQuery?.removeEventListener('change', this.handleDprChange);
    this.dprQuery = window.matchMedia?.(`(resolution: ${window.devicePixelRatio}dppx)`) ?? null;
    this.dprQuery?.addEventListener('change', this.handleDprChange);
  }

  private handleDprChange = (): void => {
    if (this.destroyed) return;
    this.setupDprWatcher();
    this.queueResize();
  };

  private maybeAdjustPerformance(time: number): void {
    if (!this.config.adaptivePerformance || time < this.nextAdjustmentTime) return;
    if (this.frameTimeAvg > 22) {
      const loweredDpr = Math.max(1, Math.min(this.dpr, 1.25));
      const reducedCount = Math.min(
        this.particleCount,
        Math.max(200, Math.floor(this.particleCount * 0.75)),
      );
      const needsDprReduce = loweredDpr < (this.dprOverride ?? this.dpr);
      const needsCountReduce = reducedCount < this.particleCount;

      if (needsDprReduce) {
        this.dprOverride = loweredDpr;
      }

      if (needsDprReduce || needsCountReduce) {
        this.nextAdjustmentTime = time + 1500;
        this.particleBudget = Math.min(this.particleBudget ?? MAX_PARTICLES, reducedCount);

        const nextCount = Math.min(
          reducedCount,
          this.getDensityAdjustedCount(this.width, this.height),
        );

        this.applyResize(this.width, this.height, nextCount);
      }
    }
  }

  private queueResize = (): void => {
    if (this.destroyed || this.resizeRafId !== null) return;
    this.resizeRafId = requestAnimationFrame(() => {
      this.resizeRafId = null;
      if (this.destroyed) return;
      this.resizeToContainer();
    });
  };

  private resizeToContainer(): void {
    const cssWidth = this.container.clientWidth;
    const cssHeight = this.container.clientHeight;
    if (cssWidth <= 0 || cssHeight <= 0) {
      this.applyResize(0, 0, 0);

      return;
    }
    if (cssWidth === this.width && cssHeight === this.height && this.getTargetDpr() === this.dpr)
      return;

    const nextCount = this.getDensityAdjustedCount(cssWidth, cssHeight);

    this.applyResize(cssWidth, cssHeight, nextCount);
  }

  private applyResize(width: number, height: number, nextCount?: number): void {
    const normalizedWidth = Math.max(0, Math.floor(width));
    const normalizedHeight = Math.max(0, Math.floor(height));
    const dpr = this.getTargetDpr(normalizedWidth, normalizedHeight);
    const count = nextCount ?? this.particleCount;

    const dimensionsChanged =
      normalizedWidth !== this.width || normalizedHeight !== this.height || dpr !== this.dpr;

    if (this.width > 0 && this.height > 0 && dimensionsChanged) {
      for (let i = 0; i < this.particleCount; i += 1) {
        this.posX[i] *= normalizedWidth / this.width;
        this.originX[i] *= normalizedWidth / this.width;
        this.posY[i] *= normalizedHeight / this.height;
      }
    }
    this.width = normalizedWidth;
    this.height = normalizedHeight;
    this.dpr = dpr;

    const physicalWidth = Math.max(1, Math.floor(this.width * this.dpr));
    const physicalHeight = Math.max(1, Math.floor(this.height * this.dpr));
    const reset = this.canvas.width !== physicalWidth || this.canvas.height !== physicalHeight;
    if (this.canvas.width !== physicalWidth) this.canvas.width = physicalWidth;
    if (this.canvas.height !== physicalHeight) this.canvas.height = physicalHeight;
    if (reset || dimensionsChanged) {
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.ctx.fillStyle = this.config.color;
    }

    this.setParticleCount(count);
    this.syncRunning();
  }

  private getDensityAdjustedCount(width: number, height: number): number {
    if (width <= 0 || height <= 0 || this.config.amount === 0) return 0;
    const limit = Math.min(this.config.maxParticles, this.particleBudget ?? MAX_PARTICLES);
    const desired = this.config.amount * (width / BASE_WIDTH) * (height / BASE_HEIGHT);
    const dpr = this.getTargetDpr(width, height);
    return desired >= limit * dpr ? limit : Math.floor(desired / dpr);
  }

  private getTargetDpr(width = this.width, height = this.height): number {
    const rawDpr = Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1;
    const base = Math.max(1, rawDpr);
    const overridden = this.dprOverride !== null ? Math.min(base, this.dprOverride) : base;

    return Math.min(
      this.config.dprCap,
      overridden,
      MAX_BUFFER_SIDE / Math.max(1, width, height),
      Math.sqrt(MAX_BUFFER_PIXELS / (Math.max(1, width) * Math.max(1, height))),
    );
  }
}
