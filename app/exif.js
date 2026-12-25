// Writes GPS position and capture time into a JPEG, so gallery apps can place the photo on a map.
const p2 = n => String(n).padStart(2, '0');
const ascii = s => ({ type: 2, count: s.length + 1, bytes: [...s].map(c => c.charCodeAt(0)).concat(0) });
const u32 = n => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255];
const u16 = n => [n >>> 8 & 255, n & 255];
const long = n => ({ type: 4, count: 1, bytes: u32(n) });
const byte = (...b) => ({ type: 1, count: b.length, bytes: b });
const rational = (...v) => ({ type: 5, count: v.length, bytes: v.flatMap(([n, d]) => [...u32(n), ...u32(d)]) });

function dms(v) {
  const t = Math.round(Math.abs(v) * 3600 * 10000); // 1/10000 second
  const sec = t % 600000, min = Math.floor(t / 600000);
  return rational([Math.floor(min / 60), 1], [min % 60, 1], [sec, 10000]);
}

function ifd(entries, start) {
  let data = [], head = u16(entries.length);
  const dataStart = start + 2 + entries.length * 12 + 4;
  for (const [tag, v] of entries) {
    head.push(...u16(tag), ...u16(v.type), ...u32(v.count));
    if (v.bytes.length <= 4) head.push(...v.bytes, ...Array(4 - v.bytes.length).fill(0));
    else {
      head.push(...u32(dataStart + data.length));
      data.push(...v.bytes);
      if (data.length % 2) data.push(0);
    }
  }
  return [...head, 0, 0, 0, 0, ...data];
}

export async function addExif(jpeg, { lat, lon, altitude, date }) {
  const local = `${date.getFullYear()}:${p2(date.getMonth() + 1)}:${p2(date.getDate())} ${p2(date.getHours())}:${p2(date.getMinutes())}:${p2(date.getSeconds())}`;
  const off = -date.getTimezoneOffset(), a = Math.abs(off);
  const zone = `${off < 0 ? '-' : '+'}${p2(Math.floor(a / 60))}:${p2(a % 60)}`;
  const gps = [
    [0, byte(2, 3, 0, 0)],
    [1, ascii(lat < 0 ? 'S' : 'N')], [2, dms(lat)],
    [3, ascii(lon < 0 ? 'W' : 'E')], [4, dms(lon)],
  ];
  if (altitude != null) gps.push([5, byte(altitude < 0 ? 1 : 0)], [6, rational([Math.round(Math.abs(altitude) * 10), 10])]);
  gps.push([7, rational([date.getUTCHours(), 1], [date.getUTCMinutes(), 1], [date.getUTCSeconds(), 1])],
    [29, ascii(`${date.getUTCFullYear()}:${p2(date.getUTCMonth() + 1)}:${p2(date.getUTCDate())}`)]);
  const main = (e, g) => ifd([[0x0132, ascii(local)], [0x8769, long(e)], [0x8825, long(g)]], 8);
  const exifAt = 8 + main(0, 0).length;
  const exif = ifd([[0x9003, ascii(local)], [0x9011, ascii(zone)]], exifAt);
  const gpsAt = exifAt + exif.length;
  const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, ...main(exifAt, gpsAt), ...exif, ...ifd(gps, gpsAt)];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const app1 = new Uint8Array([0xff, 0xe1, ...u16(body.length + 2), ...body]);
  return new Blob([jpeg.slice(0, 2), app1, jpeg.slice(2)], { type: 'image/jpeg' });
}
