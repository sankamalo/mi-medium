// Espejo en directo: las gafas mandan cada pincelada (y la pose de cabeza y mandos) al
// servidor del Mac, y la página "?ver" las reproduce para grabarlas en alta calidad.
//
// Mensajes pequeños (JSON) por /api/live + Server-Sent Events.
// Datos grandes (estado completo, deshacer) como binario por /api/live/blob.

export const CLIENT_ID = Math.random().toString(36).slice(2, 10);

// Dirección del servidor del Mac. Vacía = el mismo sitio que sirve la app (lo normal).
// Si la app está instalada desde otra web, se apunta al Mac con ?mac=IP:8443 (se recuerda).
const qsMac = new URLSearchParams(location.search).get('mac');
try { if (qsMac !== null) localStorage.setItem('miMediumMac', qsMac.trim()); } catch {}
// Abierta desde GitHub sin nada guardado: el Mac de casa, ya puesto. Se cambia en Técnico → Mac.
const DEFAULT_MAC = '192.168.1.31:8443';
let savedMac = '';
try { savedMac = localStorage.getItem('miMediumMac') || ''; } catch {}
if (!savedMac && location.hostname.endsWith('github.io')) savedMac = DEFAULT_MAC;
const normMac = (m) => (m ? (/^https?:\/\//.test(m) ? m : 'https://' + m).replace(/\/$/, '') : '');
export let API = normMac(savedMac);
export const MAC_CASA = DEFAULT_MAC;
// Por cable: si las gafas están enchufadas al Mac, su propio localhost:8080 es el Mac (ver server.py).
// Se prueba solo y se usa sin preguntar; al desenchufar se vuelve a la Wi-Fi.
const CABLE = 'http://localhost:8080', EN_GAFAS = /OculusBrowser|Quest/i.test(navigator.userAgent);
export const red = { cable: false, alCambiar: [] };
let deWifi = API;
async function ping(base, ms) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(base + '/api/ping', { signal: ctl.signal, cache: 'no-store' }); } finally { clearTimeout(t); }
}
export async function mirarCable() {
  if (!EN_GAFAS && !red.probar) return;
  let hay = false;
  try { hay = (await ping(red.probar || CABLE, 1000)).ok; } catch {}
  if (hay === red.cable) return;
  red.cable = hay;
  API = hay ? red.probar || CABLE : deWifi;
  if (server.ok) { server.ok = false; server.listeners.forEach((f) => f(false)); }
  red.alCambiar.forEach((f) => f());
}
// Cambiar de Mac sin recargar (dentro de las gafas recargar te saca de la VR).
export function setMac(m) {
  m = (m || '').trim();
  try { localStorage.setItem('miMediumMac', m); } catch {}
  deWifi = normMac(m);
  if (!red.cable) API = deWifi;
  if (server.ok) { server.ok = false; server.listeners.forEach((f) => f(false)); }
  return checkServer();
}
export const macAddress = () => deWifi.replace(/^https?:\/\//, '') || location.host;

// ¿Está el Mac al alcance? Se comprueba al arrancar y cada 10 s (sin Wi-Fi = trabajar sin él).
export const server = { ok: false, blender: false, listeners: [] };
export async function checkServer() {
  await mirarCable();
  const was = server.ok;
  try {
    const r = await ping(API, 4000); // con mala Wi-Fi puede tardar
    server.ok = r.ok;
    if (r.ok) { const j = await r.json(); server.blender = !!j.blender; server.cable = j.cable || ''; }
  } catch {
    server.ok = false;
  }
  if (server.ok !== was) server.listeners.forEach((f) => f(server.ok));
  return server.ok;
}
setInterval(checkServer, 10000);

export class Live {
  constructor(onMessage) {
    this.onMessage = onMessage;
    this.queue = [];
    this.poses = [];
    this.ws = null;
    this.timer = setInterval(() => this.flush(), 33); // ~30 veces/s: el espejo va más fluido
    server.listeners.push((ok) => (ok ? this.connect() : this.disconnect()));
    red.alCambiar.push(() => { this.ws?.close(); this.ws = null; });
    if (server.ok) this.connect();
  }

  disconnect() {
    if (this.es) this.es.close();
    this.es = null;
  }

  connect() {
    this.abrirCanal();
    if (this.es) return;
    this.es = new EventSource(API + '/api/live/stream');
    this.es.onopen = () => this.onOpen && this.onOpen(); // también al reconectarse solo
    // Cada evento es un lote: { from, msgs: [...] }
    this.es.onmessage = (e) => {
      const batch = JSON.parse(e.data);
      if (batch.from === CLIENT_ID) return;
      for (const m of batch.msgs) this.onMessage(m);
    };
  }

  // Lo que se manda va por una conexión siempre abierta. Abrir una por envío costaba varios viajes de ida
  // y vuelta cada vez. Con un servidor de antes (versión < 4) se sigue como siempre.
  async abrirCanal() {
    if (this.ws || this.abriendo) return;
    this.abriendo = true;
    try {
      const v = +(await (await fetch(API + '/api/live/version', { cache: 'no-store' })).text()) || 0;
      if (v < 4) return;
      const ws = this.ws = new WebSocket((API || location.origin).replace(/^http/, 'ws') + '/api/live/ws?papel=hub');
      ws.onmessage = () => this.alEco?.();
      ws.onclose = () => { this.alEco?.(); if (this.ws === ws) this.ws = null; setTimeout(() => server.ok && this.abrirCanal(), 1000); };
    } catch { /* al volver el Mac se intenta otra vez */ } finally { this.abriendo = false; }
  }

  // ts: cuándo ha pasado, para que el espejo lo ponga en su sitio aunque llegue tarde.
  send(msg) {
    msg.ts = Math.round(performance.now());
    this.queue.push(msg);
  }

  // Si la red se atasca, las poses esperan su turno en vez de perderse (se aclaran a partir de 2 s).
  setPose(p) {
    p.ts = Math.round(performance.now());
    this.poses.push(p);
    if (this.poses.length > 60) this.poses = this.poses.filter((_, i) => i % 2);
  }

  async flush() {
    if (!server.ok) this.queue.length = this.poses.length = 0;
    if (!this.queue.length && !this.poses.length) return;
    const canal = this.ws?.readyState === 1;
    if (canal ? this.ws.bufferedAmount > 30000 : this.sending) return;
    const batch = [...this.poses, ...this.queue];
    this.poses = [];
    this.queue = [];
    if (canal) { this.ws.send(JSON.stringify({ from: CLIENT_ID, msgs: batch })); return; }
    this.sending = true;
    try {
      await fetch(API + '/api/live', {
        method: 'POST',
        body: JSON.stringify({ from: CLIENT_ID, msgs: batch }),
      });
    } catch {
      /* sin servidor: se pierde, no pasa nada */
    }
    this.sending = false;
  }

  // Sube un binario; el servidor avisa a los demás con {t: 'blob', id, kind}.
  sendBlob(kind, buffer) { // de uno en uno, en orden
    return (this.subiendo = (this.subiendo || Promise.resolve()).then(() => this.subirBlob(kind, buffer)).catch(() => {}));
  }
  async subirBlob(kind, buffer) {
    await this.flush();
    if (!server.ok) return;
    // va por otra conexión: que no adelante a las pinceladas que ya están en camino
    if (this.ws?.readyState === 1) {
      while (this.queue.length && this.ws?.readyState === 1) { await new Promise((r) => setTimeout(r, 40)); this.flush(); }
      await new Promise((r) => { this.alEco = r; setTimeout(r, 4000); if (this.ws?.readyState === 1) this.ws.send('eco'); else r(); });
      this.alEco = null;
    }
    try {
      await fetch(API + `/api/live/blob?kind=${kind}&from=${CLIENT_ID}`, { method: 'POST', body: buffer });
    } catch {
      /* idem */
    }
  }
}

export async function fetchBlob(id) {
  const r = await fetch(API + '/api/live/blob?id=' + encodeURIComponent(id));
  if (!r.ok) throw new Error('blob ' + r.status);
  return r.arrayBuffer();
}

// Formato: [u32 longitud meta][meta JSON][trozos binarios, cada uno alineado a 4 bytes].
export function pack(meta, parts) {
  const it = packSteps(meta, parts);
  for (let r = it.next(); ; r = it.next()) if (r.done) return r.value;
}
// Lo mismo poco a poco: cede el paso cada medio mega, para repartirlo entre varias imágenes.
// parts: ArrayBuffer o vistas (se copian aquí, una sola vez).
export function* packSteps(meta, parts) {
  const metaBytes = new TextEncoder().encode(JSON.stringify(meta));
  const pad = (n) => Math.ceil(n / 4) * 4;
  let size = 4 + pad(metaBytes.length);
  for (const p of parts) size += pad(p.byteLength);
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, metaBytes.length, true);
  out.set(metaBytes, 4);
  let off = 4 + pad(metaBytes.length), done = 0;
  for (const p of parts) {
    out.set(ArrayBuffer.isView(p) ? new Uint8Array(p.buffer, p.byteOffset, p.byteLength) : new Uint8Array(p), off);
    off += pad(p.byteLength);
    if ((done += p.byteLength) > 524288) { done = 0; yield; }
  }
  return out.buffer;
}

export function unpack(buf) {
  const len = new DataView(buf).getUint32(0, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)));
  return { meta, off: 4 + Math.ceil(len / 4) * 4 };
}
