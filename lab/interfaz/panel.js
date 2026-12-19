import {gel,water,pearl,hue,tint} from './aero.js';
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

// La caja de ceras, en pastel: los bloques van en azul, coral, papel y tinta; el amarillo mantequilla es
// siempre «esto está puesto». Todo con las esquinas redondas y la tinta suave en vez de negro.
export const CERA = { soft: '#344864', red: '#ff987e', blue: '#83d6ed', yellow: '#ffda54', ink: '#172944', paper: '#fff9ec', white: '#FFFFFF', hover: '#ffeaa3' };
// Rectángulo de esquinas redondas (r puede ser una lista, una por esquina).
const box = (g, x, y, w, h, r) => {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r);
  else g.rect(x, y, w, h);
};

function deepGlass(g,y,height,h){
  const grad=g.createLinearGradient(0,y,0,y+height);
  for(const [x,l] of [[0,52],[.18,30],[.49,23],[.5,17],[.9,25],[1,38]])grad.addColorStop(x,tint(h,l));
  return grad;
}
export class CanvasPanel {
  constructor(w, h, build) {
    this.w = w;
    this.h = h;
    this.build = build;
    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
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

  draw() {
    this.widgets = this.build();
    const g = this.ctx;
    g.clearRect(0, 0, this.w, this.h);
    g.textBaseline = 'middle';
    // Los bloques van sobre un fondo negro que solo llega hasta donde acaban: esa es la línea gruesa.
    const blocks = this.widgets.filter((w) => w.type === 'block');
    const bottom = blocks.reduce((b, w) => Math.max(b, w.y + w.h), 0);
    const right = blocks.reduce((b, w) => Math.max(b, w.x + w.w), 0); // el panel sencillo solo usa la mitad
    g.fillStyle = tint(hue(),40,.36);
    box(g, 0, 0, Math.min(this.w, right + 8), bottom + 8, 34);
    g.fill();
    // Los botones de una misma fila llevan todos la misma letra: la que le quepa al texto más largo.
    const sizes = {};
    this.widgets.forEach((w) => {
      if (w.type !== 'button' || !w.group) return;
      sizes[w.group] = Math.min(sizes[w.group] ?? 99, fitSize(g, kanit, t(w.label), Math.max(26,w.size||26), w.w - 24 - (w.dot ? 50 : 0)));
    });
    let text = CERA.ink, onInk = false;
    this.widgets.forEach((w, i) => {
      const hov = i === this.hover;
      const h=w.aeroHue??hue(Math.floor(w.x/768)*3+Math.floor(w.y/160));
      if (w.type === 'block') {
        box(g, w.x, w.y, w.w, w.h, 26);
        water(g,w,h,w.color===CERA.ink);
        text = w.color === CERA.ink ? CERA.white : CERA.ink;
        onInk = w.color === CERA.ink;
      } else if (w.type === 'label') {
        const font = w.head ? kanitHead : mali;
        const str = t(w.text);
        g.fillStyle = text;
        g.textAlign = w.align || 'left';
        const size = w.wrap ? (w.size||26) : Math.max(25,w.size||26);
        if (w.wrap) {
          const lines = wrapLines(g, font, str, size, w.wrap);
          g.font = font(lines.size);
          lines.forEach((l, n) => g.fillText(l, w.x, w.y + n * lines.size * 1.22));
        } else {
          g.font = font(w.max ? fitSize(g, font, str, size, w.max) : size);
          g.fillText(str, w.x, w.y);
        }
      } else if (w.type === 'button') {
        const on = w.active?.();
        const str = t(w.label);
        // Sin apretar lleva una sombra corta; apretado se hunde sobre ella y se pone amarillo.
        const d = on ? 2 : 0, rad = Math.min(20, w.h / 2);
        if (!on && !onInk) { g.fillStyle = tint(h,24,.24); box(g, w.x + 1, w.y + 4, w.w, w.h, rad); g.fill(); }
        const accent=w.primary || (on && w.aeroHue==null);
        g.fillStyle = accent ? deepGlass(g,w.y,w.h,h) : gel(g,w.y+d,w.h,h,hov||w.fill===CERA.yellow||w.aeroHue!=null);
        if(w.prism){
          const rainbow=g.createLinearGradient(w.x,0,w.x+w.w,0);
          for(let k=0;k<=6;k++)rainbow.addColorStop(k/6,tint(k*60,81));
          g.fillStyle=rainbow;
        }
        box(g, w.x + 1.5, w.y + d + 1.5, w.w - 3, w.h - 3, rad);
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = on ? tint(h,31) : hov ? '#fff' : tint(h,52,.65);
        g.stroke();
        if (w.dot) {
          g.fillStyle = w.dot;
          g.beginPath();
          g.arc(w.x + 28, w.y + d + w.h / 2, 12, 0, Math.PI * 2);
          g.fill();
          g.lineWidth = 3;
          g.stroke();
        }
        g.fillStyle = accent ? "#fff" : tint(h,15);
        const room = w.w - 24 - (w.dot ? 50 : 0);
        g.font = kanit(w.group ? sizes[w.group] : fitSize(g, kanit, str, Math.max(26,w.size||26), room));
        g.textAlign = w.dot ? 'left' : 'center';
        g.fillText(str, w.dot ? w.x + 50 : w.x + w.w / 2, w.y + d + w.h / 2 + 1);
      } else if (w.type === 'tab') {
        // Pestaña: la puesta lleva el color de su bloque y se une a él; las otras, blancas con su color al lado.
        const on = w.active?.();
        g.fillStyle = on?deepGlass(g,w.y,w.h,hue(i)):gel(g,w.y,w.h,hue(i),hov);
        if (on) box(g,w.x,w.y,w.w,w.h,20);
        else box(g, w.x, w.y + 6, w.w, w.h - 10, 18);
        g.fill();
        if (!on) { g.fillStyle = tint(hue(i),45); g.beginPath(); g.arc(w.x + 26, w.y + w.h / 2 + 1, 11, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = on ? CERA.white : CERA.ink;
        const room = w.w - (on ? 24 : 64);
        g.font = kanitHead(fitSize(g, kanitHead, t(w.label), 28, room));
        g.textAlign = on ? 'center' : 'left';
        g.fillText(t(w.label), on ? w.x + w.w / 2 : w.x + 48, w.y + w.h / 2 + 2);
      } else if (w.type === 'thumb') {
        const on = w.active?.();
        g.fillStyle = gel(g,w.y,w.h,h,on||hov);
        box(g, w.x + 1.5, w.y + 1.5, w.w - 3, w.h - 3, 14);
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = tint(h,35,.75);
        g.stroke();
        if (w.img) g.drawImage(w.img, w.x + 8, w.y + 8, w.w - 16, w.h - 16);
      } else if (w.type === 'swatch') {
        const on = w.active?.();
        const cx = w.x + w.w / 2, cy = w.y + w.h / 2, r = Math.min(w.w, w.h) / 2;
        const disc = (rad, color) => { g.fillStyle = color; g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); g.fill(); };
        // Borde de cristal y centro fiel al pigmento de la obra.
        disc(r,on?tint(h,18):tint(h,37,.58));
        disc(r-2,hov?'white':gel(g,w.y,w.h,h,on));
        const core=r-(on?8:4);
        disc(core,w.color);
        const lens=g.createRadialGradient(cx,cy,core*.53,cx,cy,core);
        lens.addColorStop(0,'#ffffff00');lens.addColorStop(.82,'#021e4526');lens.addColorStop(1,'#ffffff94');
        disc(core,lens);
        if(!w.plus){
          g.fillStyle='#ffffffbc';g.beginPath();g.ellipse(cx-core*.27,cy-core*.64,core*.44,core*.135,-.38,0,Math.PI*2);g.fill();
          if(on){g.fillStyle='#fff';g.beginPath();g.arc(cx+r*.64,cy+r*.64,10,0,Math.PI*2);g.fill();
            g.beginPath();g.moveTo(cx+r*.64-5,cy+r*.64);g.lineTo(cx+r*.64-1,cy+r*.64+4);g.lineTo(cx+r*.64+6,cy+r*.64-5);g.lineWidth=3;g.strokeStyle=CERA.ink;g.stroke();}
        }
        // Círculo con un +: abre la rueda de color.
        if (w.plus) {
          g.fillStyle = CERA.ink;
          g.fillRect(cx - r * 0.5, cy - 3, r, 6);
          g.fillRect(cx - 3, cy - r * 0.5, 6, r);
        }
      } else if (w.type === 'slider') {
        const v = w.get();
        g.fillStyle = text;
        g.font = mali(w.h>=30?30:26);
        g.textAlign = 'left';
        g.fillText(t(w.label), w.x, w.y - 20);
        g.textAlign = 'right';
        g.fillText(t(w.text?.() ?? ''), w.x + w.w, w.y - 20);
        const inner = w.w - 26;
        // Una píldora: lo recorrido en tinta (amarillo sobre tinta) y un pomo redondo.
        g.fillStyle = CERA.white;
        box(g, w.x + 1.5, w.y + 1.5, w.w - 3, w.h - 3, w.h / 2);
        g.fill();
        g.fillStyle = gel(g,w.y,w.h,h,true);
        box(g, w.x + 1.5, w.y + 1.5, 26 + inner * v - 3, w.h - 3, w.h / 2);
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = tint(h,35,.75);
        box(g, w.x + 1.5, w.y + 1.5, w.w - 3, w.h - 3, w.h / 2);
        g.stroke();
        pearl(g,w.x+13+inner*v,w.y+w.h/2,w.h/2+(hov?10:7),h);
      }
    });
  }
}

const FALLBACK = '"Noto Sans Thai", system-ui, sans-serif';
export const kanit = (s) => `500 ${s}px "Segoe UI", "Trebuchet MS", Kanit, ${FALLBACK}`;
const kanitHead = (s) => `600 ${s}px "Segoe UI", "Trebuchet MS", Kanit, ${FALLBACK}`;
export const mali = (s) => `700 ${s}px "Segoe UI", "Trebuchet MS", Kanit, ${FALLBACK}`;

// La letra más grande (hasta size) con la que el texto cabe en room.
function fitSize(g, font, str, size, room) {
  g.font = font(size);
  const w = g.measureText(str).width;
  return w <= room ? size : Math.max(12, Math.floor((size * room) / w));
}

// Corta en líneas por los espacios. El tailandés apenas lleva espacios: si una palabra no cabe, encoge.
export function wrapLines(g, font, str, size, room) {
  const words = str.split(' ');
  const widest = words.reduce((b, x) => Math.max(b, (g.font = font(size), g.measureText(x).width)), 0);
  const fit = widest > room ? Math.max(12, Math.floor((size * room) / widest)) : size;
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
