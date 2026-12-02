import { SnowfallCanvas } from '/dist/index.js';

const form = document.querySelector('#settings');
const status = document.querySelector('#status');
const output = document.querySelector('#config');
const pause = document.querySelector('#pause');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
let snow;
let requested = true;
let respectReducedMotion = true;

function showStatus() {
  status.textContent = !requested
    ? 'Paused. The last frame stays in place.'
    : motion.matches && respectReducedMotion
      ? 'Reduced motion is on. Animation is paused.'
      : 'Animation requested. It pauses when hidden or outside the viewport.';
  pause.textContent = requested ? 'Pause' : 'Resume';
}

function apply() {
  const config = {
    amount: form.elements.amount.valueAsNumber,
    size: [0.6, form.elements.size.valueAsNumber],
    fallSpeed: [form.elements.speed.valueAsNumber / 2, form.elements.speed.valueAsNumber],
    color: form.elements.color.value,
    respectReducedMotion: !form.elements.motion.checked,
  };
  respectReducedMotion = config.respectReducedMotion;
  snow?.destroy();
  snow = new SnowfallCanvas({ canvas: 'snow', container: 'snow-wrap', config });
  snow.init();
  if (requested) snow.start();
  output.textContent = JSON.stringify(config, null, 2);
  showStatus();
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  apply();
});
pause.addEventListener('click', () => {
  requested = !requested;
  if (requested) snow.start();
  else snow.stop();
  showStatus();
});
document.querySelector('#defaults').addEventListener('click', () => {
  form.reset();
  requested = true;
  apply();
});
document.querySelector('#copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(output.textContent);
    status.textContent = 'Configuration copied.';
  } catch {
    status.textContent = 'Copy unavailable. Select the configuration below.';
    output.parentElement.open = true;
  }
});
motion.addEventListener('change', showStatus);
window.addEventListener('pagehide', () => snow.destroy());
window.addEventListener('pageshow', (event) => {
  if (event.persisted) apply();
});
apply();
