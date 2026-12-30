// Draws the location stamp. The live preview and the saved photo share this code.
const FONT = 'system-ui,-apple-system,Roboto,sans-serif';

export function formatDate(d) {
  const p = n => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset(), a = Math.abs(off);
  const h = d.getHours();
  return `${d.toLocaleDateString('en', { weekday: 'long' })}, ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ` +
    `${p(h % 12 || 12)}:${p(d.getMinutes())} ${h < 12 ? 'AM' : 'PM'} GMT ${off < 0 ? '-' : '+'}${p(Math.floor(a / 60))}:${p(a % 60)}`;
}

function wrap(ctx, text, width, max) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  const cut = lines.length > max;
  if (cut) lines.length = max;
  return lines.map((l, i) => {
    const more = cut && i === max - 1;
    if (!more && ctx.measureText(l).width <= width) return l;
    while (l && ctx.measureText(l + '…').width > width) l = [...l].slice(0, -1).join('');
    return l + '…';
  });
}

function box(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function pin(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y - r * 2, r, Math.PI * 0.85, Math.PI * 0.15);
  ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fillStyle = '#e5342b'; ctx.fill();
  ctx.lineWidth = r * 0.2; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y - r * 2, r * 0.38, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
}

// Small brand line in the bottom right corner, below the stamp.
function watermark(ctx, text, right, baseline, s, width) {
  // Joined scripts such as Kannada or Hindi must be drawn whole, so only plain letters are spaced out.
  const spaced = /^[\x20-\x7e]+$/.test(text), parts = spaced ? [...text].reverse() : [text];
  let size = 26 * s, gap = spaced ? 5 * s : 0;
  ctx.save();
  const measure = () => {
    ctx.font = `600 ${size}px ${FONT}`;
    return parts.reduce((n, c) => n + ctx.measureText(c).width + gap, 0);
  };
  const full = measure();
  if (full > width) { size *= width / full; gap *= width / full; measure(); }
  ctx.fillStyle = 'rgba(215,218,220,.72)'; // see-through gray, like phone camera watermarks
  ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = 5 * s;
  let x = right;
  for (const c of parts) {
    x -= ctx.measureText(c).width;
    ctx.fillText(c, x, baseline);
    x -= gap;
  }
  ctx.restore();
}

// Blue cone on the map showing where the camera points. Heading is in degrees from north.
function cone(ctx, x, y, heading, len) {
  const a = (heading - 90) * Math.PI / 180, half = 28 * Math.PI / 180;
  const g = ctx.createRadialGradient(x, y, 0, x, y, len);
  g.addColorStop(0, 'rgba(66,120,245,.8)'); g.addColorStop(1, 'rgba(66,120,245,.15)');
  ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, len, a - half, a + half); ctx.closePath();
  ctx.fillStyle = g; ctx.fill();
}

export function drawStamp(ctx, W, H, d) {
  const s = Math.min(W, H) / 1080, m = 24 * s, gap = 18 * s, pad = 22 * s, r = 8 * s;
  const mapSize = 270 * s;
  const total = Math.min(W - 2 * m, 1160 * s);
  const textW = total - mapSize - gap - 2 * pad;
  const rows = [];
  // Rows limited to one line shrink a little to fit before any text is cut.
  const add = (text, size, max, color = '#fff') => {
    if (!text) return;
    const font = z => ctx.font = `400 ${z * s}px ${FONT}`;
    font(size);
    if (max === 1) while (size > 26 && ctx.measureText(text).width > textW) font(--size);
    else { // a little smaller if that keeps it on one line
      let z = size;
      while (z > 27 && ctx.measureText(text).width > textW) font(--z);
      if (ctx.measureText(text).width > textW) font(size);
    }
    for (const line of wrap(ctx, text, textW, max)) rows.push({ line, font: ctx.font, h: size * 1.24 * s, size: size * s, color });
  };
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  add(d.title, 48, 1);
  add(d.address, 32, 3);
  add(d.coords, 32, 1);
  add(d.altitude, 32, 1);
  add(d.date, 32, 1);
  add(d.note && `Note : ${d.note}`, 32, 2);
  const textH = rows.reduce((n, x) => n + x.h, 0);
  const h = Math.max(mapSize, textH + 1.4 * pad);
  const x = (W - total) / 2, y = H - m - 38 * s - h;

  // Map tile, cropped from the centre so the pin stays on the spot.
  ctx.save();
  box(ctx, x, y, mapSize, h, r); ctx.clip();
  ctx.fillStyle = '#d9dfda'; ctx.fillRect(x, y, mapSize, h);
  if (d.map) {
    ctx.drawImage(d.map, x + (mapSize - h) / 2, y, h, h);
    // Google prints its name and credits along the bottom edge; keep that strip whole and visible.
    if (!d.credit) {
      const strip = 0.085, k = d.map.width;
      ctx.drawImage(d.map, 0, k * (1 - strip), k, k * strip, x, y + h - mapSize * strip, mapSize, mapSize * strip);
    }
  }
  if (d.heading != null) cone(ctx, x + mapSize / 2, y + h / 2, d.heading, 100 * s);
  pin(ctx, x + mapSize / 2, y + h / 2, 18 * s);
  if (d.map && d.credit) {
    ctx.font = `400 ${14 * s}px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fillRect(x, y + h - 22 * s, mapSize, 22 * s);
    ctx.fillStyle = '#222'; ctx.fillText(d.credit, x + 8 * s, y + h - 6 * s, mapSize - 16 * s);
  }
  ctx.restore();

  const tx = x + mapSize + gap;
  box(ctx, tx, y, total - mapSize - gap, h, r);
  ctx.fillStyle = 'rgba(12,12,12,.62)'; ctx.fill();
  let ty = y + (h - textH) / 2;
  for (const row of rows) {
    ctx.font = row.font; ctx.fillStyle = row.color;
    ctx.fillText(row.line, tx + pad, ty + row.size);
    ty += row.h;
  }
  if (d.watermark) watermark(ctx, d.watermark, W - m, H - m, s, W - 2 * m);
  ctx.restore();
}
