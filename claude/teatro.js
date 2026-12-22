// Teatro de marionetas: tu muñeco de Blender, de verdad, en tu mano.
//
// Blender manda la malla del muñeco una vez y, 60 veces por segundo, cómo están sus huesos. Aquí se
// pinta pegado a tu mano en la misma imagen en que la mueves (no espera a nadie), y se le dice a
// Blender dónde lo tienes. Solo el balanceo de brazos y piernas llega de allí.
//
//   Agarre (botón del lado): coger · Gatillo: boca · Palanca ←/→: girarlo · ↑/↓: contento/triste
//   A: grabar y parar (al parar se ve la toma sola) · B: cambiar de cámara; viendo la toma, hacer el vídeo
//   X: ver la toma o volver a actuar · Y: salir
import * as THREE from 'three';
import { API, fetchBlob, unpack } from './live.js';

const CAPA = 5; // lo que ve la cámara del reel (y nada más)
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), M4 = () => new THREE.Matrix4();
const UNO = new THREE.Vector3(1, 1, 1), EJE_Z = new THREE.Vector3(0, 0, 1);
const r4 = (x) => Math.round(x * 1e4) / 1e4;

// ---------- El canal directo con Blender (se abre una vez y se queda abierto) ----------
export class Canal {
  constructor(onAviso, onEstado, papel = 'gafas') {
    this.papel = papel;
    this.onAviso = onAviso;
    this.onEstado = onEstado;
    this.ws = null;
    this.blender = false;
    this.fallos = 0;
    this.quiere = false;
  }
  abrir() { this.quiere = true; if (!this.ws) this.conectar(); }
  cerrar() { this.quiere = false; clearTimeout(this.tt); this.ws?.close(); this.ws = null; this.blender = false; }
  get abierto() { return this.ws?.readyState === 1; }
  conectar() {
    const base = (API || location.origin).replace(/^http/, 'ws');
    let ws;
    try { ws = new WebSocket(base + '/api/live/ws?papel=' + this.papel); } catch { this.luego(); return; }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => { this.fallos = 0; };
    ws.onmessage = (e) => {
      if (typeof e.data === 'string') {
        const m = JSON.parse(e.data);
        if (m.t === 'hay') { m.antes = this.blender; this.blender = !!m.blender; this.gafas = !!m.gafas; this.espejo = !!m.espejo; }
        this.onAviso(m);
      } else this.onEstado(JSON.parse(this.dec.decode(e.data)));
    };
    ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.blender = false; this.fallos++; this.luego(); } };
  }
  dec = new TextDecoder();
  enc = new TextEncoder();
  luego() { clearTimeout(this.tt); if (this.quiere) this.tt = setTimeout(() => { if (this.quiere && !this.ws) this.conectar(); }, 1000); }
  // Estado: si la Wi-Fi va justa se salta esta imagen (la siguiente ya lleva lo nuevo). Nunca hace cola.
  estado(o) {
    if (!this.abierto || this.ws.bufferedAmount >= 1500) return false;
    this.ws.send(this.enc.encode(JSON.stringify(o)));
    return true;
  }
  aviso(o) { if (this.abierto) this.ws.send(JSON.stringify(o)); }
}

// ---------- Un muñeco ----------
class Muneco {
  constructor(buf, info) {
    const { meta, off } = unpack(buf);
    this.info = info;
    this.meta = meta;
    const n = meta.n, pad = (x) => Math.ceil(x / 4) * 4;
    let o = off;
    const lee = (T, k) => { const a = new T(buf, o, k); o += pad(k * T.BYTES_PER_ELEMENT); return a; };
    const pos = lee(Float32Array, n * 3), col = lee(Uint8Array, n * 4), idx = lee(Uint8Array, n * 4), pes = lee(Float32Array, n * 4);
    const tri = lee(Uint32Array, meta.tri);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const lin = new Float32Array(n * 3), tabla = Float32Array.from({ length: 256 }, (_, i) => new THREE.Color().setRGB(i / 255, 0, 0, THREE.SRGBColorSpace).r);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) lin[i * 3 + c] = tabla[col[i * 4 + c]];
    g.setAttribute('color', new THREE.BufferAttribute(lin, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(pes, 4));
    g.setIndex(new THREE.BufferAttribute(tri, 1));
    g.computeVertexNormals();
    if (meta.claves.length) {
      g.morphTargetsRelative = true;
      g.morphAttributes.position = meta.claves.map(([nombre, k]) => {
        const cual = lee(Uint32Array, k), d = lee(Float32Array, k * 3), a = new Float32Array(n * 3);
        for (let i = 0; i < k; i++) { const v = cual[i] * 3; a[v] = d[i * 3]; a[v + 1] = d[i * 3 + 1]; a[v + 2] = d[i * 3 + 2]; }
        const at = new THREE.BufferAttribute(a, 3);
        at.name = nombre;
        return at;
      });
    }
    this.claves = meta.claves.map(([x]) => x);
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide });
    const mesh = this.mesh = new THREE.SkinnedMesh(g, this.mat);
    mesh.frustumCulled = false;
    mesh.layers.enable(CAPA);
    const inv = [];
    this.huesos = meta.huesos.map((nombre, i) => {
      const b = new THREE.Bone();
      b.name = nombre;
      b.matrixAutoUpdate = false;
      b.matrix.set(...meta.reposo[i]);
      inv.push(b.matrix.clone().invert());
      mesh.add(b);
      return b;
    });
    mesh.bind(new THREE.Skeleton(this.huesos, inv), M4());
    // cómo está ahora cada hueso (y hacia dónde va, según lo último de Blender)
    this.bp = this.huesos.map((b) => { const p = V(), q = Q(); b.matrix.decompose(p, q, V()); return { p, q, p1: p.clone(), q1: q.clone() }; });
    this.raiz = { p: V(), q: Q(), p1: V(), q1: Q(), e: 1, nuevo: true };
    this.k1 = this.claves.map(() => 0);
    this.centro = new THREE.Vector3(...info.centro);
    this.desvio = V();
    this.mano = null; // la mano que lo tiene
    this.boca = 0;
    this.animo = 0;
  }
  // Lo último de Blender: números de 7 en 7 (posición y giro).
  llega(m, d) {
    const R = this.raiz, w = m.w;
    R.p1.set(w[0], w[1], w[2]); R.q1.set(w[3], w[4], w[5], w[6]); R.e = w[7] || 1;
    if (R.nuevo) { R.nuevo = false; R.p.copy(R.p1); R.q.copy(R.q1); }
    for (let i = 0, j = 0; i < this.bp.length && j + 6 < m.b.length; i++, j += 7) {
      this.bp[i].p1.set(m.b[j], m.b[j + 1], m.b[j + 2]);
      this.bp[i].q1.set(m.b[j + 3], m.b[j + 4], m.b[j + 5], m.b[j + 6]);
    }
    for (let i = 0; i < this.k1.length; i++) this.k1[i] = m.k[i] || 0;
    if (d) this.desvio.fromArray(d);
  }
  pinta(dt, gatillo) {
    const k = 1 - Math.exp(-dt / 0.022), R = this.raiz;
    this.bp.forEach((b, i) => {
      b.p.lerp(b.p1, k); b.q.slerp(b.q1, k);
      this.huesos[i].matrix.compose(b.p, b.q, UNO);
    });
    if (!this.mano) { R.p.lerp(R.p1, k); R.q.slerp(R.q1, k); }
    this.mesh.position.copy(R.p);
    if (this.mano) this.mesh.position.add(this.desvio); // si lo aprietas contra el suelo o contra el otro
    this.mesh.quaternion.copy(R.q);
    this.mesh.scale.setScalar(R.e);
    const mi = this.mesh.morphTargetInfluences;
    if (!mi) return;
    // con el gatillo la boca va al momento; con tu voz, manda lo que oye el Mac
    const mia = this.mano && gatillo;
    this.claves.forEach((nombre, i) => {
      let v = this.k1[i];
      if (mia) {
        if (nombre === 'boca_abierta') v = this.boca;
        else if (nombre === 'boca_cerrada') v = 1 - this.boca;
        else if (nombre === 'boca_sonrisa') v = Math.max(0, this.animo);
        else if (nombre === 'boca_triste') v = Math.max(0, -this.animo);
        else v = 0;
      }
      mi[i] += (v - mi[i]) * (mia ? 0.7 : k);
    });
  }
  tirar() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mat.dispose(); this.mesh.skeleton.dispose(); }
}

// ---------- Un cartel dibujado ----------
class Cartel {
  constructor(w, h, ancho) {
    this.c = document.createElement('canvas');
    this.c.width = w; this.c.height = h;
    this.x = this.c.getContext('2d');
    this.t = new THREE.CanvasTexture(this.c);
    this.t.colorSpace = THREE.SRGBColorSpace;
    this.m = new THREE.Mesh(new THREE.PlaneGeometry(ancho, (ancho * h) / w), new THREE.MeshBasicMaterial({ map: this.t, transparent: true, toneMapped: false }));
    this.clave = null;
  }
  // Solo se vuelve a dibujar si cambia algo.
  dibuja(clave, fn) {
    if (clave === this.clave) return;
    this.clave = clave;
    this.x.clearRect(0, 0, this.c.width, this.c.height);
    fn(this.x, this.c.width, this.c.height);
    this.t.needsUpdate = true;
  }
}
const LETRA = 'Kanit, Mali, system-ui, sans-serif';
function caja(x, a, b, w, h, r, color) { x.fillStyle = color; x.beginPath(); x.roundRect(a, b, w, h, r); x.fill(); }

// ---------- El teatro ----------
export class Teatro {
  // espejo: la ventana del Mac, que solo mira. alVer(pose) recibe lo que hacen las gafas; null = se acabó.
  constructor({ scene, renderer, sfx, luces = [], alSalir, espejo = false, alVer }) {
    Object.assign(this, { scene, renderer, sfx, alSalir, espejo, alVer });
    this.on = false;
    this.munecos = {};
    this.pidiendo = {};
    this.e = null;       // lo último de Blender
    this.tE = 0;
    this.prev = {};
    this.pend = [];
    this.vivos = []; // en el espejo: lo de Blender, con su hora
    this.canal = new Canal((m) => this.aviso(m), (m) => (m.t === 'te' ? this.delasGafas(m) : this.estado(m)), espejo ? 'espejo' : 'gafas');
    const g = this.g = new THREE.Group();
    g.visible = false;
    scene.add(g);
    // Blender tiene la Z hacia arriba y mira hacia -Y: con este giro queda de pie y de cara a ti
    this.bl = new THREE.Group();
    this.bl.rotation.x = -Math.PI / 2;
    g.add(this.bl);
    this.k = 0.45;
    this.montar(luces);
    this.tmp = { m: M4(), n: M4(), p: V(), q: Q(), s: V(), a: V(), b: V(), qa: Q(), qb: Q() };
  }

  montar(luces) {
    const g = this.g;
    const tabla = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.36, 0.03, 64), new THREE.MeshStandardMaterial({ color: 0xffc89a, roughness: 0.8 }));
    tabla.position.y = -0.015;
    const borde = new THREE.Mesh(new THREE.TorusGeometry(0.345, 0.008, 12, 64).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf2f0e6, roughness: 0.6 }));
    g.add(tabla, borde);
    // fondo que solo ve la cámara del reel
    this.fondo = new THREE.Color(0xf4b08f);
    const suelo = this.sueloReel = new THREE.Mesh(new THREE.CircleGeometry(4, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf4b08f, roughness: 0.95 }));
    suelo.layers.set(CAPA);
    g.add(suelo);
    // la cámara del reel usa las mismas luces que tú
    for (const l of luces) l.layers.enable(CAPA);
    // monitor: lo que ve la cámara, en vertical
    this.rt = new THREE.WebGLRenderTarget(360, 640, { samples: 2, type: THREE.HalfFloatType });
    this.camReel = new THREE.PerspectiveCamera(40, 9 / 16, 0.01, 100);
    this.camReel.layers.set(CAPA);
    this.bl.add(this.camReel);
    const mon = this.monitor = new THREE.Group();
    const marco = new THREE.Mesh(new THREE.BoxGeometry(0.205, 0.355, 0.012), new THREE.MeshStandardMaterial({ color: 0x23202b, roughness: 0.5 }));
    this.marco = marco;
    marco.position.z = -0.008;
    this.pantalla = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.19 * 16 / 9), new THREE.MeshBasicMaterial({ map: this.rt.texture, toneMapped: false }));
    this.rotulo = new Cartel(512, 110, 0.205);
    this.rotulo.m.position.y = 0.205;
    this.sinPlato = new Cartel(380, 676, 0.19);
    this.sinPlato.m.position.z = 0.001;
    mon.add(marco, this.pantalla, this.sinPlato.m, this.rotulo.m);
    mon.position.set(0.43, 0.24, 0.04);
    mon.rotation.y = -0.55;
    g.add(mon);
    // cartel de botones, a la izquierda
    this.botones = new Cartel(620, 900, 0.27);
    this.botones.m.position.set(-0.46, 0.24, 0.04);
    this.botones.m.rotation.y = 0.55;
    g.add(this.botones.m);
    // la cuenta atrás y los avisos, encima del escenario
    this.grande = new Cartel(900, 300, 0.54);
    this.grande.m.position.set(0, 0.5, -0.22);
    g.add(this.grande.m);
    // un aro debajo del muñeco que puedes coger
    this.aro = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.004, 8, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffe08a }));
    this.aro.visible = false;
    g.add(this.aro);
  }

  abrir(cabeza, giro) {
    this.on = true;
    this.g.visible = true;
    this.prev = {};
    this.armado = false; // hasta que sueltes los botones, no hacen nada
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(giro);
    dir.y = 0;
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
    dir.normalize();
    this.g.position.copy(cabeza).addScaledVector(dir, 0.58);
    this.g.position.y = Math.max(0.35, cabeza.y - 0.55);
    this.g.rotation.y = Math.atan2(-dir.x, -dir.z);
    this.canal.abrir();
    if (this.canal.abierto) this.canal.aviso({ t: 'pide' });
    this.g.updateMatrixWorld(true);
  }

  cerrar() {
    if (!this.on) return;
    this.on = false;
    this.g.visible = false;
    for (const m of Object.values(this.munecos)) m.mano = null;
    this.canal.estado({ t: 'te', h: {} });
    this.canal.cerrar();
    for (const [id, m] of Object.entries(this.munecos)) { m.tirar(); delete this.munecos[id]; }
    this.e = null;
    this.alSalir?.();
  }

  async aviso(m) {
    if (this.espejo && m.t === 'hay' && !m.gafas) this.dejarDeVer();
    // la ventana del Mac acaba de llegar: qué muñecos hay (así Blender no tiene que mandarlos otra vez)
    if (m.t === 'quien' && !this.espejo) this.canal.aviso(m.falta ? { t: 'pide' } : { t: 'munecos', l: Object.values(this.munecos).map((x) => x.info) });
    if (m.t === 'munecos' && this.espejo) { for (const i of m.l) if (this.munecos[i.id]?.info.blob !== i.blob) this.aviso(i); return; }
    if (m.t === 'hay' && m.blender && !m.antes && !this.espejo) this.canal.aviso({ t: 'pide' });
    if (m.t === 'hay' && !m.blender) this.e = null;
    if (m.t === 'sin') { this.munecos[m.id]?.tirar(); delete this.munecos[m.id]; }
    if (m.t !== 'muneco') return;
    this.pidiendo[m.id] = m.blob;
    try {
      const b = await fetchBlob(m.blob);
      if (this.pidiendo[m.id] !== m.blob || !this.on) return;
      this.poner(m, b);
    } catch (e) { console.warn('Teatro: no llega el muñeco', e); if (this.espejo) this.canal.aviso({ t: 'quien', falta: 1 }); }
  }

  poner(info, buf) {
    const viejo = this.munecos[info.id], n = new Muneco(buf, info);
    if (viejo) { n.mano = viejo.mano; n.off = viejo.off; n.t = viejo.t; Object.assign(n.raiz, { p: viejo.raiz.p, q: viejo.raiz.q }); viejo.tirar(); }
    this.munecos[info.id] = n;
    this.bl.add(n.mesh);
    if (this.espejo) return; // el tamaño y el sitio los dicen las gafas
    // tamaño de teatro de mesa: el más alto mide 32 cm
    this.k = 0.32 / Math.max(...Object.values(this.munecos).map((x) => x.info.alto), 1e-3);
    this.bl.scale.setScalar(this.k);
    this.suelo = Math.min(...Object.values(this.munecos).map((x) => x.info.suelo));
    this.centrado = false;
  }

  estado(m) {
    this.e = m;
    this.tE = performance.now();
    if (this.espejo) {
      // Blender contesta a la última pose que le ha llegado: es de esa hora (y un poco más, si no llega otra)
      if (this.on) this.vivos.push([(this.tTe ?? this.tE) + Math.min(100, this.tE - this.tVer), m]);
      while (this.vivos.length > 260) this.vivos.shift();
    }
    if (!this.espejo) for (const [id, x] of Object.entries(m.m)) this.munecos[id]?.llega(x, m.d?.[id]);
    if (!this.espejo && !this.centrado && Object.keys(this.munecos).length) {
      // el centro del escenario es donde están los muñecos en Blender
      const c = V();
      let k = 0;
      for (const x of Object.values(this.munecos)) if (!x.raiz.nuevo) { c.add(this.tmp.a.copy(x.centro).applyQuaternion(x.raiz.q1).multiplyScalar(x.raiz.e).add(x.raiz.p1)); k++; }
      if (k) {
        c.divideScalar(k);
        this.bl.position.set(-c.x * this.k, -this.suelo * this.k, c.y * this.k);
        this.centrado = true;
      }
    }
  }

  // Dónde está el centro del cuerpo de un muñeco, en el mundo.
  sitio(m, out) { return out.copy(m.centro).applyQuaternion(m.raiz.q).multiplyScalar(m.raiz.e).add(m.raiz.p).applyMatrix4(this.bl.matrixWorld); }

  coger(m, c, k) {
    const t = this.tmp;
    m.mano = k;
    m.t = 0;
    m.giro = 0;
    // el muñeco viene a tu mano con el giro que tenía: a partir de ahí es tu muñeca la que manda
    this.bl.getWorldQuaternion(t.qa);
    c.matrixWorld.decompose(t.p, t.q, t.s);
    m.off = { q: t.q.clone().invert().multiply(t.qa).multiply(m.raiz.q), p: this.sitio(m, t.a).sub(t.p).applyQuaternion(t.q.clone().invert()).clone() };
    m.off.p0 = m.off.p.clone();
  }

  // Cada imagen en las gafas. mandos: { L: {c, gp}, R: {c, gp} }
  frame(mandos, dt) {
    const t = this.tmp;
    this.g.updateMatrixWorld(true);
    const fresco = this.e && performance.now() - this.tE < 1500;
    const lista = Object.entries(this.munecos);
    const h = {}, antes = this.prev, ahora = {};
    let cerca = null;
    for (const k of ['R', 'L']) {
      const { c, gp } = mandos[k] || {};
      const b = (i) => !!gp?.buttons[i]?.pressed;
      ahora[k] = { g: b(1), a: b(4), b: b(5), t: gp?.buttons[0]?.value || 0 };
      const mio = lista.find(([, m]) => m.mano === k)?.[1];
      if (mio && (!c || !ahora[k].g)) { mio.mano = null; this.pulso(gp, 0.25, 20); this.sfx?.play?.('close'); }
      if (!c || !this.armado) continue;
      t.p.setFromMatrixPosition(c.matrixWorld);
      // el más cercano que esté libre; vale apretar aunque no estés encima: viene a la mano
      let mejor = null, d = 0.6;
      for (const [, m] of lista) if (!m.mano) { const x = this.sitio(m, t.a).distanceTo(t.p); if (x < d) { d = x; mejor = m; } }
      if (mejor && !(mio && mio.mano)) {
        cerca = mejor;
        if (ahora[k].g && !antes[k]?.g) { this.coger(mejor, c, k); this.pulso(gp, 0.7, 45); this.sfx?.play?.('open'); }
      }
    }
    if (!this.armado) this.armado = !['L', 'R'].some((k) => ahora[k].g || ahora[k].a || ahora[k].b || ahora[k].t > 0.3);
    else {
      const clic = (k, x) => ahora[k][x] && !antes[k]?.[x];
      if (clic('R', 'a')) { this.canal.aviso({ t: 'grabar' }); this.pulso(mandos.R?.gp, 0.9, 80); }
      if (clic('R', 'b')) { this.canal.aviso(this.e?.ver ? { t: 'video' } : { t: 'camara', d: 1 }); this.pulso(mandos.R?.gp, 0.5, 30); }
      if (clic('L', 'a')) { this.canal.aviso({ t: 'ver' }); this.pulso(mandos.L?.gp, 0.5, 30); }
      if (clic('L', 'b')) { this.prev = ahora; this.cerrar(); return; }
    }
    this.prev = ahora;

    const viendo = !!this.e?.ver;
    for (const [id, m] of lista) {
      if (m.mano && !viendo) {
        const { c, gp } = mandos[m.mano];
        m.t += dt;
        // los primeros instantes se acerca hasta quedar cogido por el cuerpo
        const u = Math.min(1, m.t / 0.18);
        m.off.p.copy(m.off.p0).multiplyScalar((1 - u) * (1 - u));
        c.matrixWorld.decompose(t.p, t.q, t.s);
        t.a.copy(m.off.p).applyQuaternion(t.q).add(t.p);              // centro del cuerpo, en el mundo
        this.bl.getWorldQuaternion(t.qa).invert();
        m.raiz.q.copy(t.qa).multiply(t.q).multiply(m.off.q).normalize(); // giro, en Blender
        // la palanca a los lados lo pone de perfil al momento; al soltarla, vuelve a mirarte
        const gx = gp?.axes?.[2] || 0, va = Math.abs(gx) > 0.2 ? gx * 1.6 : 0;
        m.giro += (va - m.giro) * (1 - Math.exp(-dt / 0.055));
        m.raiz.q.multiply(t.qb.setFromAxisAngle(EJE_Z, m.giro));
        this.bl.worldToLocal(t.a);
        m.raiz.p.copy(m.centro).applyQuaternion(m.raiz.q).multiplyScalar(-m.raiz.e).add(t.a);
        const otra = lista.length === 1 ? ahora[m.mano === 'R' ? 'L' : 'R'].t : 0;
        m.boca = Math.min(1, Math.max(ahora[m.mano].t, otra));
        const y = gp?.axes?.[3] || 0;
        m.animo = Math.abs(y) > 0.3 && Math.abs(y) > Math.abs(gx) ? -y : 0;
        const p = m.raiz.p, q = m.raiz.q;
        h[id] = { g: [r4(p.x), r4(p.y), r4(p.z), r4(q.x), r4(q.y), r4(q.z), r4(q.w)], b: r4(m.boca), e: r4(m.animo), l: mandos[m.mano].l };
      } else if (viendo && m.mano) { m.raiz.p.lerp(m.raiz.p1, 0.5); m.raiz.q.slerp(m.raiz.q1, 0.5); }
      m.pinta(dt, this.e?.boca === 'GATILLO' && !viendo);
      m.mat.emissive.setHex(m === cerca && !m.mano ? 0x2a2416 : 0);
    }
    // Para la ventana del Mac (si está), que Blender no usa: ts: la hora · v: tu cabeza · s: dónde está el
    // escenario · ant: las imágenes que no han podido salir por un atasco (así el vídeo no pierde movimiento).
    this.renderer.xr.getCamera().matrixWorld.decompose(t.p, t.q, t.s);
    const gp = this.g.position, bp = this.bl.position, v = [...t.p.toArray(), ...t.q.toArray()].map(r4);
    const c = this.mandos(mandos), o = { t: 'te', h, c, k: r4(this.k) };
    if (this.canal.espejo) {
      o.ts = Math.round(performance.now());
      Object.assign(o, { v, s: [gp.x, gp.y, gp.z, this.g.rotation.y, bp.x, bp.y, bp.z].map(r4), a: cerca ? cerca.info.id : 0 });
      if (this.pend.length) o.ant = this.pend;
    }
    if (this.canal.estado(o)) this.pend = [];
    else if (o.ts && o.ts - (this.pend.at(-1)?.ts || 0) > 30) {
      this.pend.push({ ts: o.ts, h, c, v });
      if (this.pend.length > 60) this.pend = this.pend.filter((_, i) => i % 2);
    }
    this.aro.visible = !!cerca;
    if (cerca) { this.g.worldToLocal(this.sitio(cerca, this.aro.position)); this.aro.position.y = 0.004; }
    this.carteles(fresco, lista.length);
    this.monitorea(fresco);
  }

  // ---------- En la ventana del Mac ----------
  // Lo que hacen las gafas llega por este mismo canal: ni un dato más por la Wi-Fi que para mover el muñeco.
  mirar() { this.canal.abrir(); }
  delasGafas(m) {
    if (!this.espejo) return;
    if (!m.v) { this.dejarDeVer(); return; } // han salido del teatro
    this.tVer = performance.now();
    for (const x of m.ant || []) this.unaDeAntes({ ...m, ...x, ant: null });
    this.unaDeAntes(m);
  }
  unaDeAntes(m) {
    if (!this.on) { this.on = true; this.g.visible = true; this.tQuien = this.tVer; this.canal.aviso({ t: 'quien' }); }
    // el escenario, en su sitio, para pasar los mandos de las medidas de Blender a las de la habitación
    this.colocar(m);
    const t = this.tmp, hands = [], ctl = {}, coge = new Set(Object.values(m.h).map((x) => x.l));
    this.bl.getWorldQuaternion(t.qa);
    for (const [k, lado] of [['L', 'left'], ['R', 'right']]) {
      const c = m.c?.[k];
      if (!c) { hands.push(null); continue; }
      t.p.set(c[0], c[1], c[2]).applyMatrix4(this.bl.matrixWorld);
      t.q.set(c[3], c[4], c[5], c[6]).premultiply(t.qa).normalize();
      const pose = [...t.p.toArray(), ...t.q.toArray()], n = (v) => [v, +(v > 0), +(v > 0.5)];
      hands.push(pose);
      // con el muñeco en la mano, el mando no se dibuja encima (como en las gafas)
      if (!coge.has(k)) ctl[lado] = { g: [...pose, 1], b: [...n(c[7]), 0, 0, 0, 0, 0, 0, ...n(c[10]), ...n(c[11]), 0, 0, 0], a: [c[8], c[9]] };
    }
    this.tTe = this.alVer({ head: m.v, hands, ctl, fo: 1, te: m, ts: m.ts });
  }
  colocar(m) {
    const s = m.s;
    this.g.position.set(s[0], s[1], s[2]);
    this.g.rotation.y = s[3];
    this.bl.position.set(s[4], s[5], s[6]);
    this.k = m.k;
    this.bl.scale.setScalar(m.k);
    this.g.updateMatrixWorld(true);
  }
  // d: la pose que toca enseñar (con la cámara va con retraso, y el muñeco con ella).
  frameEspejo(d, dt) {
    const ahora = performance.now();
    if (!this.on) return;
    if (ahora - this.tVer > 5000) { // un corte de red no apaga el teatro
      this.dejarDeVer();
      return;
    }
    // los huesos de Blender que tocan a la hora de esa pose
    let e = null;
    for (const [t, x] of this.vivos) { if (e && t > (d?.tp ?? ahora)) break; e = x; }
    const faltan = !Object.keys(this.munecos).length || (e && Object.keys(e.m).some((id) => !this.munecos[id]));
    if (faltan && ahora - this.tQuien > 1500) { this.tQuien = ahora; this.canal.aviso({ t: 'quien' }); }
    if (!d?.te) return;
    const m = d.te, viendo = !!e?.ver;
    this.colocar(m);
    let cerca = null;
    for (const [id, x] of Object.entries(this.munecos)) {
      if (e?.m[id] && x.visto !== e) { x.visto = e; x.llega(e.m[id], e.d?.[id]); }
      const h = m.h[id];
      x.mano = h ? h.l || 'R' : null;
      if (h) { x.raiz.p.fromArray(h.g, 0); x.raiz.q.fromArray(h.g, 3); x.boca = h.b; x.animo = h.e; }
      x.pinta(dt, e?.boca === 'GATILLO' && !viendo);
      x.mesh.visible = !x.raiz.nuevo || !!h;
      if (m.a && String(m.a) === String(id)) cerca = x;
    }
    this.aro.visible = !!cerca;
    if (cerca) { this.g.worldToLocal(this.sitio(cerca, this.aro.position)); this.aro.position.y = 0.004; }
    const fresco = !!this.e && ahora - this.tE < 1500;
    this.carteles(fresco, Object.keys(this.munecos).length);
    this.monitorea(fresco);
  }
  dejarDeVer() {
    if (!this.on) return;
    this.on = false;
    this.g.visible = false;
    for (const [id, m] of Object.entries(this.munecos)) { m.tirar(); delete this.munecos[id]; }
    this.e = null;
    this.vivos = [];
    this.alVer(null);
  }

  // Dónde está cada mando de verdad y qué dedos aprietas, en las medidas de Blender: es la mano del vídeo.
  mandos(mandos) {
    const t = this.tmp, out = {};
    this.bl.getWorldQuaternion(t.qa).invert();
    for (const k of ['R', 'L']) {
      const { c, r, l, gp } = mandos[k] || {};
      if (!c || !gp) continue;
      (r || c).matrixWorld.decompose(t.p, t.q, t.s);
      this.bl.worldToLocal(t.p);
      t.q.premultiply(t.qa).normalize();
      const b = gp.buttons, x = gp.axes;
      out[l || k] = [t.p.x, t.p.y, t.p.z, t.q.x, t.q.y, t.q.z, t.q.w, b[0]?.value || 0, x?.[2] || 0, x?.[3] || 0, +!!b[4]?.pressed, +!!b[5]?.pressed].map(r4);
    }
    return out;
  }

  pulso(gp, f, ms) { gp?.hapticActuators?.[0]?.pulse?.(f, ms); }

  // Lo que ve la cámara del reel, unas 30 veces por segundo.
  monitorea(fresco) {
    const cam = fresco && this.e.cam, r = this.renderer;
    this.pantalla.visible = !!cam;
    this.sinPlato.m.visible = !cam;
    this.sinPlato.dibuja('x', (x, w, h) => {
      caja(x, 0, 0, w, h, 14, '#3a3547');
      x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = `600 36px ${LETRA}`;
      ['Aquí verás', 'lo que ve', 'la cámara'].forEach((s, i) => x.fillText(s, w / 2, 230 + i * 46));
      x.font = `400 27px ${LETRA}`; x.fillStyle = '#d9d3e6';
      ['Pulsa B', 'y se monta', 'el plató'].forEach((s, i) => x.fillText(s, w / 2, 410 + i * 38));
    });
    this.rotulo.dibuja(cam ? cam.n + '|' + this.e.rec : 'no', (x, w, h) => {
      caja(x, 0, 6, w, h - 16, 26, cam && this.e.rec ? '#e5483f' : '#23202b');
      x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = `600 46px ${LETRA}`;
      x.fillText(cam ? cam.n : 'Cámara', w / 2, 68);
    });
    this.marco.material.color.setHex(fresco && this.e.rec ? 0xe5483f : 0x23202b);
    this.nMon = (this.nMon || 0) + 1;
    if (!cam || this.nMon % 3) return;
    const c = this.camReel;
    c.position.fromArray(cam.p); c.quaternion.fromArray(cam.q);
    const a = cam.a || 16 / 9; // alto entre ancho: en pantalla partida el muñeco ocupa la parte de arriba
    if (Math.abs(c.fov - cam.f) > 0.01 || Math.abs(c.aspect * a - 1) > 0.01) {
      c.fov = cam.f; c.aspect = 1 / a; c.updateProjectionMatrix();
      const e = a / (16 / 9);
      this.pantalla.scale.y = e; this.marco.scale.y = (0.355 - 0.338 * (1 - e)) / 0.355;
      this.rotulo.m.position.y = 0.169 * e + 0.036;
    }
    if (this.e.fondo) { this.fondo.setRGB(...this.e.fondo); this.sueloReel.material.color.copy(this.fondo); }
    c.updateMatrixWorld(true);
    const xr = r.xr.enabled, rt = r.getRenderTarget(), bg = this.scene.background, som = r.shadowMap.autoUpdate;
    r.xr.enabled = false;
    r.shadowMap.autoUpdate = false;
    this.scene.background = this.fondo;
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(this.scene, c);
    r.setRenderTarget(rt);
    this.scene.background = bg;
    r.shadowMap.autoUpdate = som;
    r.xr.enabled = xr;
  }

  carteles(fresco, cuantos) {
    const e = fresco ? this.e : null, coge = Object.values(this.munecos).some((m) => m.mano);
    let txt = '', sub = '', color = '#23202b';
    if (!this.canal.abierto) [txt, sub] = this.canal.fallos > 2 ? ['No encuentro el Mac', 'Abre La Plastilina en el Mac (si estaba abierta, ciérrala y ábrela)'] : ['Buscando el Mac…', ''];
    else if (!this.canal.blender) [txt, sub] = ['Falta Blender', 'Ábrelo en el Mac con tu marioneta'];
    else if (!cuantos && this.espejo) txt = 'Trayendo el muñeco…';
    else if (!cuantos) [txt, sub] = ['No hay marioneta', 'En Blender: Plastilina › Marioneta › Hacer marioneta'];
    else if (!e) [txt, sub] = ['Blender está ocupado…', 'Vuelve enseguida'];
    else if (e.cu) [txt, color] = [String(e.cu), '#f2a51e'];
    else if (e.rec) [txt, color] = [`● GRABANDO  ${Math.floor(e.seg / 60)}:${String(Math.floor(e.seg % 60)).padStart(2, '0')}`, '#e5483f'];
    else if (e.vid?.[0] === 2) [txt, sub, color] = ['¡Vídeo listo!', 'Está en el Mac, para compartir', '#2fa37a'];
    else if (e.vid?.[0] === 3) [txt, sub, color] = ['El vídeo no ha salido', 'Mira Blender en el Mac', '#e5483f'];
    else if (e.ver) [txt, sub, color] = e.vid?.[0] === 1 ? [`Haciendo el vídeo ${Math.round(e.vid[1] * 100)} %`, 'X: volver a actuar mientras', '#3f7fe0'] : ['¿Te gusta?', 'B: hacer el vídeo · A: otra vez', '#3f7fe0'];
    else if (!coge) [txt, sub] = ['Aprieta el botón del lado', 'y el muñeco viene a tu mano'];
    this.grande.m.visible = !!txt;
    this.grande.dibuja(txt + '|' + sub, (x, w, h) => {
      x.textAlign = 'center';
      if (e?.cu) { x.font = `700 270px ${LETRA}`; x.lineWidth = 26; x.strokeStyle = '#fff'; x.strokeText(txt, w / 2, 250); x.fillStyle = color; x.fillText(txt, w / 2, 250); return; }
      caja(x, 10, 60, w - 20, sub ? 200 : 140, 50, color);
      x.fillStyle = '#fff'; x.font = `600 ${txt.length > 24 ? 58 : 68}px ${LETRA}`; x.fillText(txt, w / 2, 152);
      x.font = `400 ${sub.length > 44 ? 27 : 38}px ${LETRA}`; x.fillText(sub, w / 2, 218);
    });
    const voz = e?.boca === 'VOZ', cara = e?.boca === 'CARA', tomas = e?.tomas || 0, nv = Math.round(Math.max(0, e?.nv ?? 0) * 8);
    this.botones.dibuja([voz, cara, tomas, !!e?.rec, !!e?.ver, e?.vid?.[0] === 1 ? Math.round(e.vid[1] * 20) : -1, voz || cara ? nv : 0, e?.nv < 0].join(), (x, w, h) => {
      caja(x, 0, 0, w, h, 44, '#fffaf0');
      const fila = (y, tecla, tcol, titulo, sub2) => {
        caja(x, 28, y, 150, 104, 34, tcol);
        x.textAlign = 'center'; x.fillStyle = '#fff'; x.font = `700 ${tecla.length > 5 ? 29 : tecla.length > 1 ? 34 : 62}px ${LETRA}`;
        x.fillText(tecla, 103, y + (tecla.length > 1 ? 64 : 74));
        x.textAlign = 'left'; x.fillStyle = '#23202b'; x.font = `600 44px ${LETRA}`; x.fillText(titulo, 204, y + 48);
        x.fillStyle = '#7a7288'; x.font = `400 29px ${LETRA}`; x.fillText(sub2, 204, y + 88);
      };
      fila(28, 'LADO', '#8a6be0', 'Coger el muñeco', 'mantén apretado');
      if (voz || cara) {
        fila(152, voz ? 'VOZ' : 'CARA', '#e8709a', voz ? 'Habla: mueve la boca' : 'Tu cara: la boca', e?.nv < 0 ? 'el Mac no te oye aún' : '');
        if (!(e?.nv < 0)) for (let i = 0; i < 8; i++) caja(x, 206 + i * 44, 220, 36, 24, 8, i < nv ? '#4cc46a' : '#e6dfd2');
      } else fila(152, 'GATILLO', '#e8709a', 'Abrir la boca', 'poco o mucho');
      fila(276, 'PALANCA', '#f2a51e', 'Lados: girarlo', 'arriba contento, abajo triste');
      fila(400, 'A', '#e5483f', e?.rec ? 'Parar de grabar' : e?.ver ? 'Grabar otra vez' : 'Grabar', e?.rec ? 'y verla' : 'cuenta 3, 2, 1');
      fila(524, 'B', '#3f7fe0', e?.ver ? 'Hacer el vídeo' : 'Cambiar de cámara', e?.vid?.[0] === 1 ? `haciéndolo: ${Math.round(e.vid[1] * 20) * 5} %` : e?.ver ? 'para compartir' : 'también grabando');
      fila(648, 'X', '#2fa37a', e?.ver ? 'Volver a actuar' : 'Ver la toma', tomas ? `tienes ${tomas}` : 'aún no hay ninguna');
      fila(772, 'Y', '#6f6a7d', 'Salir', 'volver a la plastilina');
    });
  }
}
