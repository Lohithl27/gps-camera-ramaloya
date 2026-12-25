// Tap to focus, brightness and flash. Uses the camera's own controls where the phone offers them.
import { native } from './native.js';

// The sensor sits turned inside the phone, and focus points are given in the sensor's own directions.
function toSensor(x, y, front) {
  const screenAngle = screen.orientation?.angle || 0;
  const sensor = native?.sensorAngle(front) ?? (front ? 270 : 90);
  switch ((sensor + (front ? screenAngle : -screenAngle) + 720) % 360) {
    case 90: return { x: y, y: 1 - x };
    case 180: return { x: 1 - x, y: 1 - y };
    case 270: return { x: 1 - y, y: x };
    default: return { x, y };
  }
}

export function cameraControls({ video, box, ring, slider, value }) {
  let track = null, caps = {}, tune = {}, busy = false, again = false, focusTimer, refocusTimer, valueTimer, soft = 1;

  // Each call replaces the camera's earlier tuning, so everything chosen is sent together.
  async function apply() {
    if (busy) { again = true; return; }
    busy = true;
    const set = { advanced: [{ ...tune }] }, target = track;
    try {
      await target?.applyConstraints(set);
      // Android puts a change into effect only at the next request, so send it twice.
      if (!again && target === track) await target?.applyConstraints(set);
    }
    finally { busy = false; if (again) { again = false; apply().catch(() => {}); } }
  }
  const refocuses = () => !!caps.focusMode?.includes('manual') && caps.focusMode.includes('continuous');
  const real = () => !!caps.exposureCompensation && caps.exposureCompensation.max > caps.exposureCompensation.min;

  function showValue() {
    const v = +slider.value;
    value.textContent = `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
    value.hidden = false;
    clearTimeout(valueTimer); valueTimer = setTimeout(() => value.hidden = true, 1500);
  }
  function brightness() {
    const v = +slider.value;
    if (real()) {
      const { min, max } = caps.exposureCompensation;
      tune.exposureCompensation = Math.min(max, Math.max(min, v));
      apply().catch(() => {});
    } else { // no camera control: brighten or darken the picture itself
      soft = 2 ** (v / 2);
      video.style.filter = soft === 1 ? '' : `brightness(${soft})`;
    }
    slider.setAttribute('aria-valuetext', `${v.toFixed(1)}`);
  }
  slider.oninput = () => { brightness(); showValue(); };

  function release() {
    clearTimeout(focusTimer); clearTimeout(refocusTimer);
    if (!tune.pointsOfInterest) return;
    tune.pointsOfInterest = [];
    if (tune.focusMode) tune.focusMode = 'continuous';
    apply().catch(() => {});
    delete tune.pointsOfInterest;
  }

  return {
    attach(t) {
      clearTimeout(focusTimer); clearTimeout(refocusTimer);
      track = t; caps = t.getCapabilities?.() || {}; tune = {}; soft = 1; again = false;
      video.style.filter = ''; slider.value = 0; value.hidden = true; ring.hidden = true;
      return caps;
    },
    reset() { slider.value = 0; brightness(); showValue(); },
    async torch(on) {
      tune.torch = on;
      try { await apply(); } catch (e) { tune.torch = false; throw e; }
    },
    canFocus: () => refocuses() || real(),
    focus(clientX, clientY) {
      if (!track || !this.canFocus()) return;
      const r = box.getBoundingClientRect();
      let x = (clientX - r.left) / r.width;
      const y = (clientY - r.top) / r.height;
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return;
      const p = ring.offsetParent?.getBoundingClientRect() || ring.parentElement.getBoundingClientRect();
      ring.style.left = `${clientX - p.left}px`; ring.style.top = `${clientY - p.top}px`;
      ring.hidden = false; ring.classList.remove('go'); void ring.offsetWidth; ring.classList.add('go');
      const front = video.classList.contains('mirror');
      if (front) x = 1 - x;
      tune.pointsOfInterest = [toSensor(x, y, front)];
      clearTimeout(focusTimer); clearTimeout(refocusTimer);
      if (refocuses()) {
        // Many Androids ignore 'single-shot'. Leaving autofocus and coming back makes the lens focus again here.
        tune.focusMode = 'manual';
        refocusTimer = setTimeout(() => { tune.focusMode = 'continuous'; apply().catch(() => {}); }, 200);
      }
      apply().catch(() => {});
      focusTimer = setTimeout(() => { ring.hidden = true; release(); }, 8000);
    },
    afterPhoto() { ring.hidden = true; release(); },
    // Repeats the picture-only brightness on the saved photo, matching the preview exactly.
    paint(ctx, w, h) {
      if (soft === 1) return;
      ctx.save();
      if (soft < 1) { ctx.fillStyle = `rgba(0,0,0,${1 - soft})`; }
      else { const g = Math.round(255 * (1 - 1 / soft)); ctx.globalCompositeOperation = 'color-dodge'; ctx.fillStyle = `rgb(${g},${g},${g})`; }
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    },
  };
}
