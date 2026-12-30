// Address, ground height and map image for a position.
import { native } from './native.js';

const CREDIT = { street: '© OpenStreetMap contributors', satellite: 'Esri, Maxar, Earthstar Geographics' };
const TILE = {
  street: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
  satellite: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
};

export function distance(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r;
  return Math.hypot(x, y) * R;
}

async function json(url) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 12000);
  try {
    const res = await fetch(url, { signal: c.signal });
    if (!res.ok) throw new Error(res.status);
    return await res.json();
  } finally { clearTimeout(t); }
}

const flagOf = code => /^[a-z]{2}$/i.test(code || '')
  ? ' ' + String.fromCodePoint(...[...code.toUpperCase()].map(c => 0x1f1a5 + c.charCodeAt(0))) : '';
const titleOf = (code, ...parts) => {
  const title = [...new Set(parts.filter(Boolean))].join(', ');
  return title ? title + flagOf(code) : '';
};

export async function getAddress({ lat, lon }) {
  if (native) { // Android's own address finder; the web service below is only the backup.
    const a = await native.address(lat, lon).catch(() => ({}));
    if (a.line) return { title: titleOf(a.code, a.town, a.region, a.country), address: a.line };
  }
  const r = await json(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=en&lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}`);
  if (!r.display_name) return { title: '', address: '' };
  const a = r.address || {};
  const town = a.city || a.town || a.village || a.municipality || a.county || a.state_district;
  // Skips the district and ward names that would push the postcode off the stamp.
  const street = [a.house_number, a.road].filter(Boolean).join(' ');
  const region = [a.state, a.postcode].filter(Boolean).join(' ');
  const address = street || a.suburb || a.village
    ? [...new Set([r.name, street, a.neighbourhood, a.suburb, town, region, a.country].filter(Boolean))].join(', ') : '';
  return { title: titleOf(a.country_code, town, a.state, a.country), address: address || r.display_name };
}

export async function getGround({ lat, lon }) {
  const v = (await json(`https://api.open-meteo.com/v1/elevation?latitude=${lat.toFixed(5)}&longitude=${lon.toFixed(5)}`)).elevation?.[0];
  if (!Number.isFinite(v)) throw new Error('no elevation');
  return v;
}

const loadTile = src => new Promise((ok, bad) => {
  const i = new Image();
  i.crossOrigin = 'anonymous';
  i.onload = () => ok(i); i.onerror = bad; i.src = src;
});

const googleUrl = ({ lat, lon }, style, key, size) => 'https://maps.googleapis.com/maps/api/staticmap?' + new URLSearchParams({
  center: `${lat.toFixed(6)},${lon.toFixed(6)}`, zoom: 17, size: `${size}x${size}`, scale: 2,
  maptype: style === 'satellite' ? 'satellite' : 'roadmap', key,
});

// Asks Google for one tiny map. Returns '' when the key works, or the reason it does not.
export async function checkKey(key) {
  const res = await fetch(googleUrl({ lat: 12.3052, lon: 76.6552 }, 'street', key, 64));
  return res.ok ? '' : (await res.text()).slice(0, 300) || 'Unknown reason.';
}

// With the person's own Google key the picture comes from Google, otherwise from the free map tiles.
export async function getMap(at, style, key) {
  if (key) {
    try { return { canvas: await loadTile(googleUrl(at, style, key, 256)), google: true }; }
    catch { /* wrong key, limit reached or offline: use the free map */ }
  }
  return { canvas: await tileMap(at, style), credit: CREDIT[style] };
}

async function tileMap({ lat, lon }, style) {
  const size = 512, z = 17, n = 2 ** z, rad = lat * Math.PI / 180;
  const left = (lon + 180) / 360 * n * 256 - size / 2;
  const top = (1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2 * n * 256 - size / 2;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d'), jobs = [];
  for (let x = Math.floor(left / 256); x * 256 < left + size; x++)
    for (let y = Math.floor(top / 256); y * 256 < top + size; y++)
      jobs.push(loadTile(TILE[style](z, (x + n) % n, y)).then(i => ctx.drawImage(i, Math.round(x * 256 - left), Math.round(y * 256 - top))));
  await Promise.all(jobs);
  return c;
}
