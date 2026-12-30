import { drawStamp, formatDate } from './stamp.js';
import { addExif } from './exif.js';
import { native } from './native.js';
import { cameraControls } from './controls.js';
import { checkKey, distance, getAddress, getGround, getMap } from './place.js';

const $ = id => document.getElementById(id);
const video = $('video'), overlay = $('overlay');
const controls = cameraControls({ video, box: overlay, ring: $('ring'), slider: $('bright'), value: $('brightValue') });
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const settings = { map: 'satellite', altSource: native ? 'gps' : 'ground', units: 'm', note: '', watermark: 'RAMALOYA', googleKey: '', ...store.get('settings', {}) };
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

let running = false, facing = 'environment', stream = null, camRun = 0, watchId = null;
let heading = null, fix = null, shot = null, busy = false, toastTimer;
// Each lookup remembers where it was made, so an old address is never put on a new place.
const info = { address: null, ground: null, map: null };
const tried = { address: 0, ground: 0, map: 0 }, loading = {};

function toast(text) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 4000);
}

/* ---------- camera ---------- */
function stopCamera() {
  camRun++;
  stream?.getTracks().forEach(t => t.stop());
  stream = null; video.srcObject = null;
}

async function startCamera() {
  stopCamera();
  const run = camRun;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('insecure');
  const s = await navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 4032 }, height: { ideal: 3024 }, aspectRatio: { ideal: 4 / 3 }, resizeMode: { ideal: 'none' } },
  });
  if (run !== camRun) return s.getTracks().forEach(t => t.stop());
  stream = s;
  video.srcObject = s;
  const track = s.getVideoTracks()[0];
  video.classList.toggle('mirror', (track.getSettings().facingMode || facing) === 'user');
  $('torch').hidden = !controls.attach(track).torch;
  $('light').hidden = false;
  $('torch').setAttribute('aria-pressed', 'false');
  await video.play().catch(() => {});
}

function cameraError(e) {
  $('startText').textContent = {
    NotAllowedError: 'Camera access is blocked. ' +
      (native ? 'Open phone Settings, Apps, GPS Camera, Permissions and allow the camera.' : 'Allow the camera for this site in your browser settings, then try again.'),
    NotFoundError: 'No camera was found on this device.',
    NotReadableError: 'Another app is using the camera. Close it, then try again.',
    Error: 'The camera only works when this page is opened over https.',
  }[e.name] || 'The camera could not start. Try again.';
  $('startBtn').textContent = 'Try again';
  $('start').hidden = false; $('light').hidden = $('ring').hidden = true; running = false;
  $('shutter').disabled = $('flip').disabled = true;
  stopLocation();
}

/* ---------- location ---------- */
function stopLocation() {
  native?.stop();
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = null; fix = null; heading = null;
}

function startLocation() {
  stopLocation();
  gps('wait', 'Finding your location');
  if (native) return native.watch(p => {
    if (p.state === 'heading') { heading = p.degrees ?? null; return; }
    if (p.state === 'fix') {
      fix = { lat: p.lat, lon: p.lon, accuracy: p.accuracy, altitude: p.altitude ?? null };
      gps(p.accuracy <= 50 ? 'ok' : 'wait', `GPS ±${Math.round(p.accuracy)} m`);
      return lookup();
    }
    if (p.state !== 'searching') fix = null;
    if (!fix) gps(p.state === 'searching' ? 'wait' : 'bad',
      { blocked: 'Location is blocked', off: 'Turn on Location' }[p.state] || 'Searching for GPS signal');
  });
  if (!navigator.geolocation) return gps('bad', 'No GPS on this device');
  watchId = navigator.geolocation.watchPosition(p => {
    const c = p.coords;
    fix = { lat: c.latitude, lon: c.longitude, accuracy: c.accuracy, altitude: c.altitude };
    gps(c.accuracy <= 50 ? 'ok' : 'wait', `GPS ±${Math.round(c.accuracy)} m`);
    lookup();
  }, e => {
    if (e.code === 1) { fix = null; gps('bad', 'Location is blocked'); }
    else if (!fix) gps('wait', 'Searching for GPS signal');
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}

function gps(state, text) {
  if ($('gps').textContent !== text) $('gps').textContent = text;
  $('gps').dataset.state = state;
  $('shutter').classList.toggle('wait', !fix);
}

const near = (item, m) => item && fix && distance(item.at, fix) <= m;

async function load(key, limit, fetcher, valid = () => true) {
  if (loading[key] || (near(info[key], limit) && valid(info[key]))) return;
  if (Date.now() - tried[key] < 5000) return;
  loading[key] = true; tried[key] = Date.now();
  const at = fix;
  try { info[key] = { at, ...await fetcher(at) }; } catch { /* offline: tried again by the timer */ }
  loading[key] = false;
}

function lookup() {
  if (!fix || !running) return;
  const key = settings.googleKey, style = settings.map + key;
  load('address', 20, getAddress);
  if (settings.altSource === 'ground' || fix.altitude == null) load('ground', 20, async at => ({ value: await getGround(at) }));
  load('map', 15, async at => ({ ...await getMap(at, settings.map, key), style }), i => i.style === style);
}

function altitude() {
  if (settings.altSource === 'ground' && near(info.ground, 100)) return info.ground.value;
  // In the Android app a missing sensor height falls back to the ground height.
  return fix?.altitude ?? (native && near(info.ground, 100) ? info.ground.value : null);
}

function stampData(date) {
  const alt = altitude(), a = near(info.address, 100) ? info.address : null;
  const map = near(info.map, 60) ? info.map : null;
  const deg = v => `${v.toFixed(6)}°`;
  return {
    title: a?.title || (fix ? 'Current location' : 'Waiting for GPS'),
    address: a?.address || '',
    coords: fix ? `Lat ${deg(fix.lat)} Long ${deg(fix.lon)}` : '',
    altitude: !fix ? '' : alt == null ? 'Altitude not available'
      : `Altitude ${settings.units === 'ft' ? Math.round(alt * 3.28084) + ' ft' : Math.round(alt) + ' m'}`,
    date: formatDate(date), note: settings.note.trim(),
    map: map?.canvas, credit: map?.credit, watermark: settings.watermark,
    // The phone reports where its back points; the front camera looks the other way.
    heading: heading == null ? null : video.classList.contains('mirror') ? heading + 180 : heading,
  };
}

/* ---------- live preview ---------- */
function preview() {
  if (!$('review').hidden) return;
  overlay.hidden = !running || !video.videoWidth || video.readyState < 2;
  if (overlay.hidden) return;
  const box = $('stage').getBoundingClientRect(), k = Math.min(box.width / video.videoWidth, box.height / video.videoHeight);
  const w = video.videoWidth * k, h = video.videoHeight * k, dpr = devicePixelRatio || 1;
  overlay.style.cssText = `left:${(box.width - w) / 2}px;top:${(box.height - h) / 2}px;width:${w}px;height:${h}px`;
  overlay.width = Math.round(w * dpr); overlay.height = Math.round(h * dpr);
  drawStamp(overlay.getContext('2d'), overlay.width, overlay.height, stampData(new Date()));
}
setInterval(() => { lookup(); preview(); }, 500);
addEventListener('resize', preview);

/* ---------- taking photos ---------- */
async function takePhoto() {
  if (busy) return;
  if (!fix) return toast($('gps').dataset.state === 'bad'
    ? (native ? 'Turn on Location and allow it for GPS Camera in your phone settings.' : 'Allow location for this site in your phone settings, then reopen the app.') : 'Still finding your location. Try again in a moment.');
  if (!video.videoWidth || video.readyState < 2) return;
  busy = true;
  try {
    const date = new Date(), c = document.createElement('canvas');
    c.width = video.videoWidth; c.height = video.videoHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(video, 0, 0);
    controls.paint(ctx, c.width, c.height);
    controls.afterPhoto();
    drawStamp(ctx, c.width, c.height, stampData(date));
    const meta = { lat: fix.lat, lon: fix.lon, altitude: altitude(), date };
    $('flash').classList.remove('go'); void $('flash').offsetWidth; $('flash').classList.add('go');
    // Not toBlob: Android delays it for seconds while the live camera is running.
    const data = c.toDataURL('image/jpeg', 0.92);
    if (!data.startsWith('data:image/jpeg')) throw new Error('encode');
    const jpeg = await (await fetch(data)).blob();
    const p = n => String(n).padStart(2, '0');
    const name = `GPS_${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}.jpg`;
    if (shot) URL.revokeObjectURL(shot.url);
    const file = new File([await addExif(jpeg, meta)], name, { type: 'image/jpeg' });
    shot = { file, url: URL.createObjectURL(file) };
    $('lastImg').src = shot.url; $('lastImg').hidden = false; $('lastBtn').disabled = false;
    if (native) keep(shot);
    openReview();
  } catch { toast('The photo could not be created. Try again.'); }
  busy = false;
}

// Android app: saves in the background while the photo is already on screen.
async function keep(s) {
  s.saving = true;
  try { s.uri = await native.save(s.file); toast('Saved to your gallery.'); }
  catch { toast('The photo is not saved yet. Open it and tap Save to try again.'); }
  s.saving = false;
  if (s === shot && !$('review').hidden) openReview();
}

const canShare = () => !!(shot && navigator.canShare?.({ files: [shot.file] }));

function openReview() {
  $('photo').src = shot.url;
  $('share').hidden = native ? !shot.uri : isIOS || !canShare();
  $('share').classList.toggle('primary', !!shot.uri);
  $('save').hidden = !!shot.uri;
  $('save').disabled = !!shot.saving;
  $('save').textContent = shot.saving ? 'Saving…' : 'Save';
  $('review').hidden = false; $('camera').inert = true;
  $(shot.uri ? 'share' : 'save').focus({ preventScroll: true });
}
function closeReview() { $('review').hidden = true; $('camera').inert = false; preview(); }

async function share() {
  if (native) return native.share(shot.uri);
  try { await navigator.share({ files: [shot.file] }); }
  catch (e) { if (e.name !== 'AbortError') toast('Sharing did not work. Try again.'); }
}

async function save() {
  if (native) { keep(shot); return openReview(); }
  // iPhone web apps can only reach Photos through the share sheet ("Save Image").
  if (isIOS && canShare()) return share();
  const a = document.createElement('a');
  a.href = shot.url; a.download = shot.file.name; a.click();
  toast('Saved to your Downloads.');
}

/* ---------- controls ---------- */
async function start() {
  $('startBtn').disabled = true;
  try {
    await startCamera();
    running = true; store.set('started', true);
    $('start').hidden = true;
    $('shutter').disabled = $('flip').disabled = false;
    startLocation();
  } catch (e) { cameraError(e); }
  $('startBtn').disabled = false;
}
$('startBtn').onclick = start;
$('shutter').onclick = takePhoto;
$('flip').onclick = async () => {
  facing = facing === 'user' ? 'environment' : 'user';
  try { await startCamera(); } catch (e) { cameraError(e); }
};
$('torch').onclick = async () => {
  const on = $('torch').getAttribute('aria-pressed') !== 'true';
  try {
    await controls.torch(on);
    $('torch').setAttribute('aria-pressed', String(on));
  } catch { toast('The flash is not available.'); }
};
$('stage').onclick = e => { if (running && !e.target.closest('#light,#start')) controls.focus(e.clientX, e.clientY); };
$('lightReset').onclick = () => controls.reset();
$('lastBtn').onclick = openReview;
$('retake').onclick = closeReview;
$('save').onclick = save;
$('share').onclick = share;

const form = $('settings').querySelector('form');
for (const k of Object.keys(settings)) if (form.elements[k]) form.elements[k].value = settings[k];
form.oninput = e => {
  settings[e.target.name] = e.target.value;
  store.set('settings', settings);
  if (e.target.name === 'map') tried.map = 0;
  lookup(); preview();
};
$('openSettings').onclick = () => $('settings').showModal();

/* ---------- first setup: own watermark and own Google key ---------- */
const setup = $('setup'), setupForm = setup.querySelector('form'), { watermark: markField, googleKey: keyField } = setupForm.elements;
function openSetup() {
  markField.value = settings.watermark; keyField.value = settings.googleKey;
  $('keyError').hidden = true;
  if (!setup.open) setup.showModal();
}
$('openSetup').onclick = () => { $('settings').close(); openSetup(); };
setupForm.onsubmit = async e => {
  e.preventDefault();
  const key = keyField.value.trim();
  if (key && key !== settings.googleKey) {
    $('setupDone').disabled = true; $('setupDone').textContent = 'Checking your key…';
    // Without internet the key is kept and tried later.
    const problem = await checkKey(key).catch(() => '');
    $('setupDone').disabled = false; $('setupDone').textContent = 'Continue';
    if (problem) {
      $('keyError').textContent = `Google did not accept this key. ${problem} Correct it, or clear the box to use the free map.`;
      $('keyError').hidden = false;
      return keyField.focus();
    }
  }
  settings.watermark = markField.value.trim(); settings.googleKey = key;
  store.set('settings', settings);
  tried.map = 0; setup.close();
};
setup.onclose = () => { store.set('setup', true); begin(); };
function begin() {
  if (running) { lookup(); preview(); }
  else if (native || store.get('started', false)) start();
}

// Free the camera in the background and take a fresh location on return.
document.addEventListener('visibilitychange', () => {
  if (!running) return;
  if (document.hidden) { stopCamera(); stopLocation(); gps('wait', 'Paused'); }
  else { startCamera().catch(cameraError); startLocation(); }
});

if (native) {
  $('altHint').textContent = 'The GPS sensor gives your height above sea level, also in tall buildings. If it has no reading, ground height is used.';
  $('dataHint').textContent = 'Photos stay on this phone. Your coordinates are sent to Google for the address, to Google, OpenStreetMap or Esri for the map, and to Open-Meteo when ground height is used.';
  // Back button: close what is open first, then leave the app.
  window.__back = () => {
    if (setup.open) { setup.close(); return true; }
    if ($('settings').open) { $('settings').close(); return true; }
    if (!$('review').hidden) { closeReview(); return true; }
    return false;
  };
}
if (store.get('setup', false)) begin(); else openSetup();
if (!native && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
