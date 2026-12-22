// Mini interfaz dibujada en un canvas, para usarla dentro de las gafas
// (se apunta con el rayo del mando derecho y se pulsa con el gatillo).
//
import { t } from './i18n.js';

// Widgets: { type: 'block' | 'label' | 'button' | 'slider' | 'swatch', x, y, w, h, ... }
//   block: color (lo que va después se dibuja encima y toma de él el color del texto)
//   button: label, active(), onClick(), group (misma letra en toda la fila), plain (sin mayúsculas)
//   thumb: img (lienzo), active(), onClick()
//   slider: label, get() 0..1, set(t), text()     swatch: color, active(), onClick()
//   tab: label, color, active(), onClick()
//   label: text, size, head (letra de botón), max (encoge para caber), wrap (ancho: corta en líneas)

// La caja de ceras. Los bloques van en «blue», «red» y papel; «yellow» es siempre «esto está puesto».
// Los nombres se quedan (todo el programa los usa), pero el color cambia con el tema que elijas.
export const CERA = { soft: '#4a4553', red: '#F2958B', blue: '#93ADF4', yellow: '#FFDF85', ink: '#2B2733', paper: '#FFF8EA', white: '#FFFFFF', hover: '#FFF1C4' };
// Temas: cajas de ceras de colegio. Azul = tonos de mar; rojo = cálidos; verde = bosque; rosa = chuches.
export const TEMAS = {
  ceras: { name: 'Ceras', blue: '#7DB4F5', red: '#FF8C7A', yellow: '#FFD84D', paper: '#FFF6DF', ink: '#2B2733', soft: '#4a4553', hover: '#FFF0B8' },
  mar: { name: 'Mar', blue: '#5EC8F0', red: '#8EA2FF', yellow: '#FFE45C', paper: '#E8F7FF', ink: '#173049', soft: '#2f4a63', hover: '#FFF6C2' },
  fresa: { name: 'Fresa', blue: '#FFB25C', red: '#FF6F7D', yellow: '#FFE14D', paper: '#FFF0E4', ink: '#3A1E22', soft: '#5a3238', hover: '#FFF2B5' },
  rana: { name: 'Rana', blue: '#7FD97A', red: '#FFBE5C', yellow: '#FFF06B', paper: '#EFFBE4', ink: '#1E3322', soft: '#34503a', hover: '#FFFAC2' },
  chuche: { name: 'Chuche', blue: '#C4A2F7', red: '#FF95C6', yellow: '#FFE173', paper: '#FFF0F8', ink: '#36203F', soft: '#55395f', hover: '#FFF3C4' },
};
// Cambia los colores de CERA (el mismo objeto, así lo ve todo el mundo). Devuelve el mapa viejo → nuevo.
export function setTema(id) {
  const tm = TEMAS[id] || TEMAS.ceras, swap = {};
  for (const k of ['blue', 'red', 'yellow', 'paper', 'ink', 'soft', 'hover']) {
    if (CERA[k] !== tm[k]) swap[CERA[k].toLowerCase()] = tm[k];
    CERA[k] = tm[k];
  }
  return swap;
}

// Azar con semilla: cada cosa tiembla siempre igual (si no, el panel bailaría al redibujarse).
const rand = (a, b) => {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
// Rectángulo de esquinas redondas dibujado a mano: el borde tiembla un poco, como hecho con cera.
const box = (g, x, y, w, h, r, seed = x * 7 + y * 13, amp = 1.8) => {
  if (Array.isArray(r)) r = r[0];
  r = Math.max(2, Math.min(r, w / 2, h / 2));
  const pts = [];
  const seg = (x0, y0, x1, y1, nx, ny) => {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 24));
    for (let i = 0; i < n; i++) pts.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, nx, ny]);
  };
  const arc = (cx, cy, a0) => {
    for (let i = 0; i < 3; i++) { const a = a0 + (i / 3) * (Math.PI / 2); pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, Math.cos(a), Math.sin(a)]); }
  };
  seg(x + r, y, x + w - r, y, 0, -1); arc(x + w - r, y + r, -Math.PI / 2);
  seg(x + w, y + r, x + w, y + h - r, 1, 0); arc(x + w - r, y + h - r, 0);
  seg(x + w - r, y + h, x + r, y + h, 0, 1); arc(x + r, y + h - r, Math.PI / 2);
  seg(x, y + h - r, x, y + r, -1, 0); arc(x + r, y + r, Math.PI);
  const n = pts.length, P = pts.map(([px, py, nx, ny], i) => { const d = (rand(seed, i) - 0.5) * 2 * amp; return [px + nx * d, py + ny * d]; });
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const m0 = mid(P[n - 1], P[0]);
  g.beginPath();
  g.moveTo(m0[0], m0[1]);
  for (let i = 0; i < n; i++) { const m = mid(P[i], P[(i + 1) % n]); g.quadraticCurveTo(P[i][0], P[i][1], m[0], m[1]); }
  g.closePath();
};
// El grano de la cera: trazos cortos y torcidos, claros y oscuros, que se ven sobre cualquier color.
let grain = null;
function grainPattern(g) {
  if (grain) return grain;
  const c = document.createElement('canvas');
  c.width = c.height = 192;
  const q = c.getContext('2d');
  q.lineCap = 'round';
  for (let i = 0; i < 900; i++) {
    const x = rand(i, 1) * 192, y = rand(i, 2) * 192, len = 4 + rand(i, 3) * 14, a = -1.05 + (rand(i, 4) - 0.5) * 0.5;
    const light = rand(i, 5) < 0.62;
    q.strokeStyle = light ? `rgba(255,255,255,${0.1 + rand(i, 6) * 0.22})` : `rgba(0,0,0,${0.03 + rand(i, 6) * 0.06})`;
    q.lineWidth = 0.8 + rand(i, 7) * 1.8;
    for (const dx of [0, 192, -192]) for (const dy of [0, 192, -192]) {
      q.beginPath();
      q.moveTo(x + dx, y + dy);
      q.lineTo(x + dx + Math.cos(a) * len, y + dy + Math.sin(a) * len);
      q.stroke();
    }
  }
  grain = g.createPattern(c, 'repeat');
  return grain;
}
// Relleno de cera: el color, y encima el grano, solo dentro de la forma que acabas de trazar.
function crayonFill(g, color, seed = 0, strength = 1) {
  g.fillStyle = color;
  g.fill();
  const p = grainPattern(g);
  p.setTransform(new DOMMatrix([1, 0, 0, 1, (seed * 37) % 192, (seed * 53) % 192]));
  g.globalAlpha = strength;
  g.fillStyle = p;
  g.fill();
  g.globalAlpha = 1;
}
// Contorno de cera: una pasada firme y otra más fina, un pelín movida y a trozos.
function crayonStroke(g, color, width = 3) {
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
  g.save();
  g.translate(0.9, -0.7);
  g.globalAlpha = 0.45;
  g.lineWidth = width * 0.55;
  g.setLineDash([9, 4, 3, 5]);
  g.stroke();
  g.restore();
}
// Letra de niño: cada letra un poco torcida y a su altura. El tailandés va recto (sus acentos van pegados).
const THAI = /[\u0E00-\u0E7F]/;
export function scribble(g, str, x, y, align = 'left', seed = 0) {
  if (!str) return;
  if (THAI.test(str)) { g.textAlign = align; g.fillText(str, x, y); return; }
  // Cuanto más pequeña la letra, menos tiembla: lo pequeño tiene que leerse bien.
  const fs = parseFloat(g.font.split(' ')[1]) || 24, amp = Math.max(0.2, Math.min(1, (fs - 16) / 18));
  const ch = [...str], ws = ch.map((c) => g.measureText(c).width);
  const total = g.measureText(str).width, k = total / (ws.reduce((a, b) => a + b, 0) || 1);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  g.textAlign = 'left';
  ch.forEach((c, i) => {
    const w = ws[i] * k;
    if (c !== ' ') {
      const a = (rand(seed, i * 3) - 0.5) * 0.16 * amp, dy = (rand(seed, i * 3 + 1) - 0.5) * 3.4 * amp;
      g.save();
      g.translate(cx + w / 2, y + dy);
      g.rotate(a);
      g.fillText(c, -ws[i] / 2, 0);
      g.restore();
    }
    cx += w;
  });
}
// Iconos dibujados (los SVG de iconos/), teñidos del color de la tinta. Al llegar, se redibuja el panel.
const ICONS = {};
export const iconListeners = new Set();
function icon(name, color) {
  let e = ICONS[name];
  if (!e) {
    e = ICONS[name] = { img: new Image(), tint: {} };
    e.img.onload = () => { e.ok = true; iconListeners.forEach((f) => f()); };
    e.img.src = new URL(`./iconos/${name}.svg`, import.meta.url).href;
  }
  if (!e.ok) return null;
  if (!e.tint[color]) {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const q = c.getContext('2d');
    q.drawImage(e.img, 4, 4, 88, 88);
    q.globalCompositeOperation = 'source-in';
    q.fillStyle = color;
    q.fillRect(0, 0, 96, 96);
    e.tint[color] = c;
  }
  return e.tint[color];
}
const seedOf = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; };

export class CanvasPanel {
  // scale: el lienzo tiene más píxeles que la maqueta (letras más nítidas en las gafas); todo se mide en maqueta.
  // pad: margen alrededor (en maqueta) para el borde de la paleta. thumb: 'left' | 'right', el hueco del pulgar.
  constructor(w, h, build, scale = 1, pad = 0) {
    this.w = w;
    this.h = h;
    this.scale = scale;
    this.pad = pad;
    this.thumb = 'left';
    this.build = build;
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.round((w + 2 * pad) * scale);
    this.canvas.height = Math.round((h + 2 * pad) * scale);
    this.ctx = this.canvas.getContext('2d');
    this.widgets = [];
    this.hover = -1;
    this.drag = null;
    this.wasDown = false;
  }

  hit(px, py) {
    for (let i = this.widgets.length - 1; i >= 0; i--) {
      const w = this.widgets[i];
      if (w.type === 'label' || w.type === 'block') continue;
      if (px >= w.x && px <= w.x + w.w && py >= w.y && py <= w.y + w.h) return i;
    }
    return -1;
  }

  // (px, py) en píxeles del canvas o null si el rayo no toca el panel. Devuelve true si redibujar.
  pointer(px, py, down) {
    const prevHover = this.hover;
    this.hover = px === null ? -1 : this.hit(px, py);
    let changed = prevHover !== this.hover;
    if (changed && this.hover >= 0) this.onFeel?.('hover', this.widgets[this.hover]);
    if (down && !this.wasDown && this.hover >= 0) {
      const w = this.widgets[this.hover];
      this.onFeel?.('press', w);
      if (w.type === 'slider') this.drag = w;
      else w.onClick?.();
      changed = true;
    }
    if (this.drag && px !== null) {
      const d = this.drag;
      const v = Math.max(0, Math.min(1, (px - d.x) / d.w));
      d.set(v);
      // Las muescas del deslizador, como una ruedecita.
      const notch = Math.round(v * 24);
      if (notch !== this.notch) this.onFeel?.('step', d, v);
      this.notch = notch;
      changed = true;
    }
    if (!down) this.drag = null;
    this.wasDown = down;
    return changed;
  }

  // Repintarlo entero la próxima vez (han llegado letras, iconos o dibujos nuevos).
  invalidate() { this.keys = null; }

  // Todo lo que hace que un widget se vea como se ve: si no cambia, no hay que repintarlo.
  key(w, i, sizes) {
    return [w.type, w.x, w.y, w.w, w.h, w.label && t(w.label), w.type === 'label' ? t(w.text) : w.text ? t(w.text() ?? '') : '', w.active?.() ? 1 : 0, w.get?.(), w.color, w.fill, w.icon, w.dot,
      w.size, w.max, w.wrap, w.align, w.head, w.plain, w.plus, sizes[w.group], this.drag === w ? 1 : 0, !this.hoverOverlay && i === this.hover ? 1 : 0].join('\u0001');
  }
  // Lo que ocupa de verdad en el lienzo, con su sombra y su temblor: [x0, y0, x1, y1].
  area(w) {
    if (w.type === 'slider') return [w.x - 22, w.y - 46, w.x + w.w + 22, w.y + w.h + 14];
    if (w.type !== 'label') return [w.x - 7, w.y - 7, w.x + w.w + 7, w.y + w.h + (w.type === 'tab' ? 34 : 12)];
    const g = this.ctx, font = w.head ? headFont : mali, size = Math.max(20, w.size || 26), str = t(w.text);
    let n = 1, width;
    if (w.wrap) { n = wrapLines(g, font, str, size, w.wrap).length; width = w.wrap; }
    else { g.font = font(size); width = g.measureText(str).width; if (w.max) width = Math.min(width, w.max * 1.1); }
    const x = w.align === 'center' ? w.x - width / 2 : w.align === 'right' ? w.x - width : w.x;
    return [x - 14, w.y - size * 0.8, x + width + 14, w.y + size * (0.8 + (n - 1) * 1.22)];
  }

  // Dibuja solo lo que ha cambiado desde la última vez. Devuelve false si no había nada que cambiar
  // (y entonces no hay que volver a subirlo a la tarjeta gráfica, que es lo caro).
  draw() {
    const before = this.widgets;
    this.widgets = this.build();
    const g = this.ctx;
    const P = this.pad;
    // Los bloques van sobre un fondo de tinta que solo llega hasta donde acaban: esa es la línea gruesa.
    const blocks = this.widgets.filter((w) => w.type === 'block');
    const bottom = blocks.reduce((b, w) => Math.max(b, w.y + w.h), 0);
    const right = blocks.reduce((b, w) => Math.max(b, w.x + w.w), 0); // el panel sencillo solo usa la mitad
    // Los botones de una misma fila llevan todos la misma letra: la que le quepa al texto más largo.
    const sizes = {};
    this.widgets.forEach((w) => {
      if (w.type === 'tab') { // todas las pestañas con la misma letra, esté cual esté puesta
        sizes[w.group] = Math.min(sizes[w.group] ?? 99, fitSize(g, headFont, t(w.label), 28, w.w - 56));
        return;
      }
      if (w.type !== 'button' || !w.group) return;
      const ix = w.icon && !(w.h > 80 && w.w < w.h * 2.6) ? Math.min(w.h * 0.62, w.h >= 80 ? 64 : 40) + 8 : 0;
      sizes[w.group] = Math.min(sizes[w.group] ?? 99, fitSize(g, btnFont, t(w.label), w.size || 26, w.w - 16 - (w.dot ? 50 : 0) - ix));
    });
    const keys = this.widgets.map((w, i) => this.key(w, i, sizes));
    const frame = [bottom, right, this.thumb, CERA.ink, CERA.paper, CERA.yellow, CERA.white].join();
    let zone = null; // null = todo
    if (this.keys && this.frame === frame && this.keys.length === keys.length) {
      const ch = [];
      keys.forEach((k, i) => { if (k !== this.keys[i]) ch.push(i); });
      if (!ch.length) return false;
      if (ch.length < 14 && !ch.some((i) => this.widgets[i].type === 'block' || before[i].type === 'block')) {
        const s = this.scale; // a píxeles enteros: si no, se vería la costura
        zone = ch.flatMap((i) => [this.area(before[i]), this.area(this.widgets[i])])
          .map(([a, b, c, d]) => [Math.floor((a + P) * s), Math.floor((b + P) * s), Math.ceil((c + P) * s), Math.ceil((d + P) * s)]);
      }
    }
    this.keys = keys;
    this.frame = frame;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (zone) {
      g.beginPath();
      for (const [a, b, c, d] of zone) g.rect(a, b, c - a, d - b);
      g.clip();
    }
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.setTransform(this.scale, 0, 0, this.scale, P * this.scale, P * this.scale);
    g.textBaseline = 'middle';
    const inZone = (w) => {
      if (!zone) return true;
      const s = this.scale, [a, b, c, d] = this.area(w);
      return zone.some((q) => (a + P) * s < q[2] && (c + P) * s > q[0] && (b + P) * s < q[3] && (d + P) * s > q[1]);
    };
    if (P) {
      // La paleta de pintor: esquinas muy redondas y un hueco para el pulgar en el lado de la mano.
      const pw = Math.min(this.w, right + 8) + 2 * P - 4, ph = bottom + 8 + 2 * P - 4;
      box(g, -P + 2, -P + 2, pw, ph, 120, 1, 3);
      crayonFill(g, CERA.ink, 1, 0.6);
      const hx = this.thumb === 'right' ? pw - P + 2 : -P + 2, hy = -P + ph * 0.62;
      g.save();
      g.globalCompositeOperation = 'destination-out';
      box(g, hx - 30, hy - 40, 60, 80, 30, 77, 2);
      g.fill();
      g.restore();
    } else {
      box(g, 2, 2, Math.min(this.w, right + 8) - 4, bottom + 4, 34, 1, 2.4);
      crayonFill(g, CERA.ink, 1, 0.6);
    }
    let text = CERA.ink, onInk = false;
    this.widgets.forEach((w, i) => {
      const hov = !this.hoverOverlay && i === this.hover, seed = Math.round(w.x) * 7 + Math.round(w.y) * 13;
      if (w.type !== 'block' && !inZone(w)) return;
      if (w.type === 'block') {
        box(g, w.x, w.y, w.w, w.h, 26, seed, 2.2);
        crayonFill(g, w.color, seed, w.color === CERA.ink ? 0.7 : 1);
        text = w.color === CERA.ink ? CERA.paper : CERA.ink;
        onInk = w.color === CERA.ink;
      } else if (w.type === 'label') {
        const font = w.head ? headFont : mali;
        const str = t(w.text);
        g.fillStyle = text;
        const size = Math.max(20, w.size || 26); // nada por debajo de 20: en las gafas no se lee
        if (w.wrap) {
          const lines = wrapLines(g, font, str, size, w.wrap);
          g.font = font(lines.size);
          lines.forEach((l, n) => scribble(g, l, w.x, w.y + n * lines.size * 1.22, w.align || 'left', seed + n));
        } else {
          g.font = font(w.max ? fitSize(g, font, str, size, w.max) : size);
          scribble(g, str, w.x, w.y, w.align || 'left', seed);
        }
      } else if (w.type === 'button') {
        const on = w.active?.();
        const str = t(w.label);
        // Sin apretar lleva una sombra de cera; apretado se hunde sobre ella y se pone del color de «puesto».
        const d = on ? 3 : 0, rad = Math.min(20, w.h / 2);
        if (!on && !onInk) { box(g, w.x + 1, w.y + 5, w.w, w.h, rad, seed + 5); g.fillStyle = CERA.ink; g.fill(); }
        box(g, w.x + 1.5, w.y + d + 1.5, w.w - 3, w.h - 3, rad, seed);
        crayonFill(g, on ? CERA.yellow : hov ? CERA.hover : (w.fill || CERA.white), seed, 0.9);
        crayonStroke(g, onInk && on ? CERA.white : CERA.ink, 3);
        if (w.dot) {
          box(g, w.x + 16, w.y + d + w.h / 2 - 12, 24, 24, 12, seed + 9, 1.2);
          crayonFill(g, w.dot, seed + 9);
          crayonStroke(g, CERA.ink, 2.5);
        }
        // Icono a la izquierda (o arriba, si el botón es alto y estrecho), un poco torcido.
        let ix = 0;
        const im = w.icon && icon(w.icon, CERA.ink);
        if (im) {
          const tall = !w.dot && w.h > 80 && w.w < w.h * 2.6;
          const s = tall ? Math.min(w.h * 0.48, w.w * 0.5) : Math.min(w.h * 0.62, w.h >= 80 ? 64 : 40);
          g.save();
          g.translate(tall ? w.x + w.w / 2 : w.x + 12 + s / 2, tall ? w.y + d + 10 + s / 2 : w.y + d + w.h / 2);
          g.rotate((rand(seed, 99) - 0.5) * 0.25);
          g.drawImage(im, -s / 2, -s / 2, s, s);
          g.restore();
          if (tall) w._tall = s; else ix = s + 8;
        }
        g.fillStyle = CERA.ink; // tinta llena: más contraste
        const room = w.w - 16 - (w.dot ? 50 : 0) - ix;
        g.font = btnFont(w.group ? sizes[w.group] : fitSize(g, btnFont, str, w.size || 26, room));
        const ty = w._tall ? w.y + d + 18 + w._tall + (w.h - w._tall - 18) / 2 - 4 : w.y + d + w.h / 2 + 2;
        scribble(g, str, w.dot ? w.x + 50 : w.x + ix + (w.w - ix) / 2, ty, w.dot ? 'left' : 'center', seedOf(str));
        w._tall = 0;
      } else if (w.type === 'tab') {
        // Pestaña: la puesta lleva el color de su bloque y se une a él; las otras, blancas con su color al lado.
        const on = w.active?.();
        if (on) { g.beginPath(); g.roundRect ? g.roundRect(w.x, w.y, w.w, w.h + 26, [22, 22, 0, 0]) : g.rect(w.x, w.y, w.w, w.h + 26); }
        else box(g, w.x, w.y + 6, w.w, w.h - 10, 18, seed);
        crayonFill(g, on ? w.color : hov ? CERA.hover : CERA.white, seed, on && w.color === CERA.ink ? 0.7 : 1);
        if (!on) { box(g, w.x + 15, w.y + w.h / 2 - 10, 22, 22, 11, seed + 3, 1.2); crayonFill(g, w.color, seed + 3); }
        g.fillStyle = on && w.color === CERA.ink ? CERA.paper : CERA.ink;
        g.font = headFont(sizes[w.group]);
        scribble(g, t(w.label), on ? w.x + w.w / 2 : w.x + 44, w.y + w.h / 2 + 2, on ? 'center' : 'left', seedOf(w.label));
      } else if (w.type === 'thumb') {
        const on = w.active?.();
        box(g, w.x + 1.5, w.y + 1.5, w.w - 3, w.h - 3, 14, seed);
        crayonFill(g, on ? CERA.yellow : hov ? CERA.hover : CERA.white, seed, 0.8);
        crayonStroke(g, CERA.ink, 3);
        if (w.img) g.drawImage(w.img, w.x + 8, w.y + 8, w.w - 16, w.h - 16);
      } else if (w.type === 'swatch') {
        // Pegotes de cera redondos, cada uno un poco distinto.
        const on = w.active?.();
        const cx = w.x + w.w / 2, cy = w.y + w.h / 2, r = Math.min(w.w, w.h) / 2;
        const blob = (rad, color, s, amp = 1.6) => { box(g, cx - rad, cy - rad, rad * 2, rad * 2, rad, s, amp); crayonFill(g, color, s, 0.85); };
        blob(r, CERA.ink, seed);
        if (on) { blob(r - 5, CERA.yellow, seed + 1); blob(r - 13, CERA.ink, seed + 2, 1); blob(r - 17, w.color, seed + 3, 1); }
        else blob(r - (hov ? 8 : 5), w.color, seed + 1);
        // Círculo con un +: abre la rueda de color.
        if (w.plus) {
          g.strokeStyle = CERA.ink;
          g.lineCap = 'round';
          g.lineWidth = 6;
          g.beginPath();
          g.moveTo(cx - r * 0.48, cy + 1); g.lineTo(cx + r * 0.5, cy - 1);
          g.moveTo(cx - 1, cy - r * 0.48); g.lineTo(cx + 1, cy + r * 0.5);
          g.stroke();
        }
      } else if (w.type === 'slider') {
        const v = w.get();
        g.fillStyle = text;
        g.font = mali(25);
        scribble(g, t(w.label), w.x, w.y - 20, 'left', seed);
        scribble(g, t(w.text?.() ?? ''), w.x + w.w, w.y - 20, 'right', seed + 1);
        const inner = w.w - 26;
        // Una píldora: lo recorrido en tinta (en «puesto» sobre tinta) y un pomo redondo.
        box(g, w.x + 1.5, w.y + 1.5, w.w - 3, w.h - 3, w.h / 2, seed);
        crayonFill(g, CERA.white, seed, 0.7);
        box(g, w.x + 1.5, w.y + 1.5, 26 + inner * v - 3, w.h - 3, w.h / 2, seed + 1);
        crayonFill(g, onInk ? CERA.yellow : CERA.ink, seed + 1, 0.8);
        box(g, w.x + 1.5, w.y + 1.5, w.w - 3, w.h - 3, w.h / 2, seed);
        crayonStroke(g, CERA.ink, 3);
        const kr = w.h / 2 + 7, kx = w.x + 13 + inner * v, ky = w.y + w.h / 2;
        box(g, kx - kr, ky - kr, kr * 2, kr * 2, kr, seed + 2, 1.5);
        crayonFill(g, hov || this.drag === w ? CERA.hover : CERA.yellow, seed + 2);
        crayonStroke(g, CERA.ink, 3);
      }
    });
    g.restore();
    return true;
  }
}

const FALLBACK = '"Noto Sans Thai", system-ui, sans-serif';
export const kanit = (s) => `500 ${s}px Kanit, ${FALLBACK}`;
export const mali = (s) => `700 ${s}px Mali, ${FALLBACK}`;
// Botones y títulos, también a mano: Mali, la letra redonda de cuaderno.
const btnFont = mali, headFont = mali;

// La letra más grande (hasta size) con la que el texto cabe en room.
function fitSize(g, font, str, size, room) {
  g.font = font(size);
  const w = g.measureText(str).width;
  return w <= room ? size : Math.max(17, Math.floor((size * room) / w));
}

// Corta en líneas por los espacios. El tailandés apenas lleva espacios: si una palabra no cabe, encoge.
export function wrapLines(g, font, str, size, room) {
  const words = str.split(' ');
  const widest = words.reduce((b, x) => Math.max(b, (g.font = font(size), g.measureText(x).width)), 0);
  const fit = widest > room ? Math.max(17, Math.floor((size * room) / widest)) : size;
  g.font = font(fit);
  const lines = [];
  let cur = '';
  for (const x of words) {
    const next = cur ? cur + ' ' + x : x;
    if (cur && g.measureText(next).width > room) { lines.push(cur); cur = x; } else cur = next;
  }
  lines.push(cur);
  lines.size = fit;
  return lines;
}
