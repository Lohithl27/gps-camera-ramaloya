// Connects the page to the Android app. On the website there is no bridge and `native` is null.
const bridge = window.GPSNative;
const replies = new Map();
let nextId = 1, onGps = () => {};

window.__native = (kind, data) => {
  if (kind === 'gps') return onGps(data);
  replies.get(data.id)?.(data); replies.delete(data.id);
};
const ask = send => new Promise((ok, bad) => {
  const id = nextId++;
  replies.set(id, ok); send(id);
  setTimeout(() => { if (replies.delete(id)) bad(new Error('timeout')); }, 15000);
});

export const native = bridge ? {
  watch(fn) { onGps = fn; bridge.startLocation(); },
  stop() { onGps = () => {}; bridge.stopLocation(); },
  address: (lat, lon) => ask(id => bridge.address(id, lat, lon)),
  sensorAngle(front) { const a = bridge.sensorAngle(front); return a < 0 ? null : a; },
  share: uri => bridge.share(uri),
  async save(file) {
    const url = await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(file); });
    const { uri } = await ask(id => bridge.save(id, file.name, url.slice(url.indexOf(',') + 1)));
    if (!uri) throw new Error('not saved');
    return uri;
  },
} : null;
