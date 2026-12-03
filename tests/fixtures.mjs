export function dom(t, { observer = true } = {}) {
  const saved = new Map();
  const cleanup = [];
  const install = (key, value) => {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  };
  const events = () => {
    const listeners = new Map();
    return {
      listeners,
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      emit(type, event = { preventDefault() {} }) {
        for (const fn of listeners.get(type) ?? []) fn(event);
      },
    };
  };
  const window = { ...events(), devicePixelRatio: 1 };
  const document = {
    ...events(),
    visibilityState: 'visible',
    defaultView: window,
    getElementById: () => null,
    querySelector: () => null,
  };
  class HTMLElement {
    constructor() {
      Object.assign(this, events());
    }
    ownerDocument = document;
    clientWidth = 1920;
    clientHeight = 1080;
  }
  class HTMLCanvasElement extends HTMLElement {
    writes = [];
    transforms = [];
    clears = 0;
    _width = 300;
    _height = 150;
    ctx = {
      setTransform: (...args) => this.transforms.push(args),
      clearRect: () => {
        this.clears += 1;
      },
      beginPath() {},
      moveTo() {},
      fill() {},
      fillRect() {},
      arc() {},
    };
    get width() {
      return this._width;
    }
    set width(value) {
      this.writes.push('width');
      this._width = value;
    }
    get height() {
      return this._height;
    }
    set height(value) {
      this.writes.push('height');
      this._height = value;
    }
    getContext() {
      return this.ctx;
    }
  }
  Object.assign(window, { HTMLElement, HTMLCanvasElement });
  const frames = new Map();
  let id = 0;
  const observers = [];
  install('window', window);
  install('document', document);
  install('requestAnimationFrame', (fn) => {
    frames.set(++id, fn);
    return id;
  });
  install('cancelAnimationFrame', (id) => frames.delete(id));
  install(
    'ResizeObserver',
    observer
      ? class {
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
        }
      : undefined,
  );
  t.after(() => {
    for (const fn of cleanup.reverse()) fn();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  return {
    cleanup,
    window,
    document,
    frames,
    observers,
    canvas: new HTMLCanvasElement(),
    container: new HTMLElement(),
    flush(time = performance.now()) {
      const pending = [...frames.values()];
      frames.clear();
      for (const fn of pending) fn(time);
    },
  };
}
