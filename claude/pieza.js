// Piezas importadas (FBX, OBJ, GLB): entran como malla, tal cual vienen de Blender o de otro programa.
// No se pasan a vóxel al entrar; si luego quieres esculpirlas, «A vóxel» usa meshField de aquí.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export const PIECE_TYPES = ['fbx', 'obj', 'glb'];
const PIECE_FIT = 0.35; // lo que mide lo más largo de la pieza al entrar, como las referencias

async function loadRoot(kind, buf) {
  if (kind === 'fbx') {
    const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
    return new FBXLoader().parse(buf, '');
  }
  if (kind === 'obj') {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
    return new OBJLoader().parse(new TextDecoder().decode(buf));
  }
  if (kind === 'glb') {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    return (await new GLTFLoader().parseAsync(buf, '')).scene;
  }
  throw new Error('tipo');
}

// Color de un material, en sRGB de 0 a 1 (como el resto de colores de las capas).
function matColor(m) {
  const c = m?.color ? m.color.clone() : new THREE.Color(0xd9d2c5);
  if (c.r > 0.97 && c.g > 0.97 && c.b > 0.97) c.setHex(0xd9d2c5); // blanco por defecto de OBJ: barro claro
  return c.convertLinearToSRGB();
}

// De los bytes a { positions, normals, colors, quads, base }. Las caras de 4 lados se recuperan (los
// lectores las parten en dos triángulos seguidos); los triángulos van como quad con el último repetido.
export async function parsePiece(name, buf) {
  const kind = name.split('.').pop().toLowerCase();
  const root = await loadRoot(kind, buf);
  root.updateMatrixWorld(true);
  const P = [], N = [], C = [];
  const area = new Map(); // cuánto ocupa cada color: el que más, es el color de la capa
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nm = new THREE.Matrix3();
  root.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry;
    if (!g.attributes.position) return;
    g = g.index ? g.toNonIndexed() : g.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(o.matrixWorld);
    nm.getNormalMatrix(o.matrixWorld);
    const pos = g.attributes.position, nor = g.attributes.normal, vc = g.attributes.color;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const groups = g.groups.length ? g.groups : [{ start: 0, count: pos.count, materialIndex: 0 }];
    for (const gr of groups) {
      const col = matColor(mats[gr.materialIndex] ?? mats[0]);
      const end = Math.min(pos.count, gr.start + gr.count);
      for (let i = gr.start; i + 2 < end; i += 3) {
        a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
        const ar = b.clone().sub(a).cross(c.clone().sub(a)).length();
        if (!(ar > 0)) continue; // triángulos sin área: fuera
        for (let k = 0; k < 3; k++) {
          P.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k));
          N.push(nor.getX(i + k), nor.getY(i + k), nor.getZ(i + k));
          if (vc) {
            const v = new THREE.Color(vc.getX(i + k), vc.getY(i + k), vc.getZ(i + k)).convertLinearToSRGB();
            C.push(v.r, v.g, v.b);
          } else C.push(col.r, col.g, col.b);
        }
        const key = col.getHex();
        area.set(key, (area.get(key) || 0) + ar);
      }
    }
  });
  if (!P.length) throw new Error('vacío');
  // Centrada y a su tamaño.
  const box = new THREE.Box3().setFromArray(P), mid = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  const k = PIECE_FIT / (Math.max(sz.x, sz.y, sz.z) || 1);
  for (let i = 0; i < P.length; i += 3) {
    P[i] = (P[i] - mid.x) * k; P[i + 1] = (P[i + 1] - mid.y) * k; P[i + 2] = (P[i + 2] - mid.z) * k;
  }
  // Une los vértices iguales (misma posición, normal y color): las aristas duras siguen duras.
  let geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  geo = mergeVertices(geo, 1e-6);
  const idx = geo.index.array, pos = geo.attributes.position.array;
  const quads = [];
  const fn = (i, out) => {
    const p = (j) => out.set(pos[idx[i + j] * 3], pos[idx[i + j] * 3 + 1], pos[idx[i + j] * 3 + 2]);
    p(0); const x = out.clone(); p(1); const y = out.clone(); p(2);
    return y.sub(x).cross(out.sub(x)).normalize();
  };
  const t = new THREE.Vector3();
  // Cada cara de 4 lados sale como dos triángulos seguidos que comparten una arista (al revés).
  for (let i = 0; i < idx.length; i += 3) {
    const t1 = [idx[i], idx[i + 1], idx[i + 2]];
    let q = null;
    if (i + 3 < idx.length) {
      const t2 = [idx[i + 3], idx[i + 4], idx[i + 5]];
      for (let k = 0; k < 3 && !q; k++) {
        const x = t1[k], y = t1[(k + 1) % 3];
        for (let j = 0; j < 3; j++) {
          if (t2[j] === y && t2[(j + 1) % 3] === x) {
            const d = t2[(j + 2) % 3];
            if (!t1.includes(d) && fn(i, t).dot(fn(i + 3, new THREE.Vector3())) > 0.7) q = [x, d, y, t1[(k + 2) % 3]];
            break;
          }
        }
      }
    }
    if (q) { quads.push(...q); i += 3; } else quads.push(t1[0], t1[1], t1[2], t1[2]);
  }
  let best = 0, base = 0xd9d2c5;
  for (const [hex, v] of area) if (v > best) { best = v; base = hex; }
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(geo.attributes.normal.array),
    colors: new Float32Array(geo.attributes.color.array),
    quads: new Uint32Array(quads),
    base: '#' + base.toString(16).padStart(6, '0'),
  };
}

// ---------- De malla a distancia con signo (para «A vóxel») ----------
// Distancia: el triángulo más cercano, buscado en una rejilla de cubos. Signo: la normal del punto más
// cercano (cara, arista o vértice, como Bærentzen y Aanæs); lejos de la superficie, tres rayos y gana
// la mayoría (así un agujero pequeño en la malla no la vacía).
export function meshField(positions, quads, colors = null) {
  // Vértices soldados solo por posición: las costuras de UV y las aristas duras no abren la malla.
  const weld = new Map(), W = [], remap = new Uint32Array(positions.length / 3);
  const q = (v) => Math.round(v * 1e5);
  for (let i = 0; i < remap.length; i++) {
    const key = q(positions[i * 3]) + ',' + q(positions[i * 3 + 1]) + ',' + q(positions[i * 3 + 2]);
    let w = weld.get(key);
    if (w === undefined) { w = W.length / 3; weld.set(key, w); W.push(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]); }
    remap[i] = w;
  }
  const V = new Float64Array(W), T = [], Tsrc = [];
  for (let i = 0; i < quads.length; i += 4) {
    const a = remap[quads[i]], b = remap[quads[i + 1]], c = remap[quads[i + 2]], d = remap[quads[i + 3]];
    if (a !== b && b !== c && a !== c) { T.push(a, b, c); Tsrc.push(quads[i]); }
    if (c !== d && a !== d && a !== c) { T.push(a, c, d); Tsrc.push(quads[i]); }
  }
  const nt = T.length / 3;
  const FN = new Float64Array(nt * 3), VN = new Float64Array(V.length), EN = new Map();
  const ekey = (u, v) => (u < v ? u * 4294967296 + v : v * 4294967296 + u);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let t = 0; t < nt; t++) {
    const ids = [T[t * 3], T[t * 3 + 1], T[t * 3 + 2]];
    const p = ids.map((v) => [V[v * 3], V[v * 3 + 1], V[v * 3 + 2]]);
    const e1 = sub(p[1], p[0]), e2 = sub(p[2], p[0]), n = norm(cross(e1, e2));
    FN.set(n, t * 3);
    for (let k = 0; k < 3; k++) {
      // Normal del vértice: pesada por el ángulo de cada cara en él.
      const u = norm(sub(p[(k + 1) % 3], p[k])), v = norm(sub(p[(k + 2) % 3], p[k]));
      const ang = Math.acos(Math.max(-1, Math.min(1, dot(u, v))));
      for (let j = 0; j < 3; j++) VN[ids[k] * 3 + j] += n[j] * ang;
      const key = ekey(ids[k], ids[(k + 1) % 3]), e = EN.get(key) || [0, 0, 0];
      for (let j = 0; j < 3; j++) e[j] += n[j];
      EN.set(key, e);
      for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], p[k][j]); hi[j] = Math.max(hi[j], p[k][j]); }
    }
  }
  // Rejilla de cubos con los triángulos que tocan cada uno.
  const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1;
  const cs = span / 96, dims = [0, 1, 2].map((j) => Math.max(1, Math.ceil((hi[j] - lo[j]) / cs) + 1));
  // En forma compacta (CSR): start[c]..start[c+1] son los triángulos del cubo c.
  const NC = dims[0] * dims[1] * dims[2], cnt = new Int32Array(NC + 1);
  const cell = (v, j) => Math.max(0, Math.min(dims[j] - 1, Math.floor((v - lo[j]) / cs)));
  const tbox = (t, f) => [0, 1, 2].map((j) => cell(f(V[T[t * 3] * 3 + j], V[T[t * 3 + 1] * 3 + j], V[T[t * 3 + 2] * 3 + j]), j));
  const each = (t, fn2) => {
    const mn = tbox(t, Math.min), mx = tbox(t, Math.max);
    for (let z = mn[2]; z <= mx[2]; z++) for (let y = mn[1]; y <= mx[1]; y++) for (let x = mn[0]; x <= mx[0]; x++) fn2(x + dims[0] * (y + dims[1] * z));
  };
  for (let t = 0; t < nt; t++) each(t, (c) => cnt[c + 1]++);
  for (let c = 0; c < NC; c++) cnt[c + 1] += cnt[c];
  const fillAt = cnt.slice(0, NC), list = new Int32Array(cnt[NC]);
  for (let t = 0; t < nt; t++) each(t, (c) => { list[fillAt[c]++] = t; });
  // Suma acumulada 3D de cubos ocupados: dice en un momento si hay algo de malla dentro de una caja.
  const D0 = dims[0] + 1, D1 = dims[1] + 1, S = new Int32Array(D0 * D1 * (dims[2] + 1));
  for (let z = 1; z <= dims[2]; z++) for (let y = 1; y <= dims[1]; y++) for (let x = 1; x <= dims[0]; x++) {
    const c = x - 1 + dims[0] * (y - 1 + dims[1] * (z - 1)), o = cnt[c + 1] > cnt[c] ? 1 : 0;
    const at = (i, j, k) => S[i + D0 * (j + D1 * k)];
    S[x + D0 * (y + D1 * z)] = o + at(x - 1, y, z) + at(x, y - 1, z) + at(x, y, z - 1) - at(x - 1, y - 1, z) - at(x - 1, y, z - 1) - at(x, y - 1, z - 1) + at(x - 1, y - 1, z - 1);
  }
  const any = (x0, y0, z0, x1, y1, z1) => {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); z0 = Math.max(0, z0);
    x1 = Math.min(dims[0] - 1, x1) + 1; y1 = Math.min(dims[1] - 1, y1) + 1; z1 = Math.min(dims[2] - 1, z1) + 1;
    if (x0 >= x1 || y0 >= y1 || z0 >= z1) return false;
    const at = (i, j, k) => S[i + D0 * (j + D1 * k)];
    return at(x1, y1, z1) - at(x0, y1, z1) - at(x1, y0, z1) - at(x1, y1, z0) + at(x0, y0, z1) + at(x0, y1, z0) + at(x1, y0, z0) - at(x0, y0, z0) > 0;
  };
  // Para los rayos: los triángulos por columnas, en cada uno de los tres ejes.
  const RB = 128, cols = [0, 1, 2].map(() => new Map());
  const rc = (v, j) => Math.max(0, Math.min(RB - 1, Math.floor(((v - lo[j]) / span) * RB)));
  for (let t = 0; t < nt; t++) for (let ax = 0; ax < 3; ax++) {
    const u = (ax + 1) % 3, w = (ax + 2) % 3;
    const us = [0, 1, 2].map((k) => V[T[t * 3 + k] * 3 + u]), ws = [0, 1, 2].map((k) => V[T[t * 3 + k] * 3 + w]);
    for (let j = rc(Math.min(...ws), w); j <= rc(Math.max(...ws), w); j++) for (let i = rc(Math.min(...us), u); i <= rc(Math.max(...us), u); i++) {
      const key = i + RB * j;
      let l = cols[ax].get(key);
      if (!l) cols[ax].set(key, (l = []));
      l.push(t);
    }
  }
  const JIT = [1.234567e-7, -2.71828e-7, 3.14159e-7];
  // Cuántas veces corta un rayo desde p hacia +eje: impar = dentro.
  function ray(px, py, pz, ax) {
    const p = [px + JIT[0], py + JIT[1], pz + JIT[2]], u = (ax + 1) % 3, w = (ax + 2) % 3;
    const l = cols[ax].get(rc(p[u], u) + RB * rc(p[w], w));
    if (!l) return 0;
    let n = 0;
    for (const t of l) {
      const A = T[t * 3] * 3, B = T[t * 3 + 1] * 3, C = T[t * 3 + 2] * 3;
      const au = V[A + u] - p[u], aw = V[A + w] - p[w], bu = V[B + u] - p[u], bw = V[B + w] - p[w], cu = V[C + u] - p[u], cw = V[C + w] - p[w];
      const e0 = bu * cw - bw * cu, e1 = cu * aw - cw * au, e2 = au * bw - aw * bu;
      if (!((e0 >= 0 && e1 >= 0 && e2 >= 0) || (e0 <= 0 && e1 <= 0 && e2 <= 0))) continue;
      const s = e0 + e1 + e2;
      if (!s) continue;
      const x = (e0 * V[A + ax] + e1 * V[B + ax] + e2 * V[C + ax]) / s;
      if (x > p[ax]) n++;
    }
    return n & 1;
  }
  const inside = (x, y, z) => ray(x, y, z, 0) + ray(x, y, z, 1) + ray(x, y, z, 2) >= 2;

  // El triángulo más cercano dentro de far: { d2, t, s, u, v } (s = punto en coordenadas baricéntricas).
  const cp = { d2: 0, t: -1, b: [0, 0, 0] };
  // Por anillos de cubos, de dentro afuera: se para en cuanto ningún cubo más lejano puede ganar.
  function nearest(x, y, z, far) {
    cp.d2 = far * far; cp.t = -1;
    const R = Math.ceil(far / cs);
    const cx = Math.floor((x - lo[0]) / cs), cy = Math.floor((y - lo[1]) / cs), cz = Math.floor((z - lo[2]) / cs);
    if (!any(cx - R, cy - R, cz - R, cx + R, cy + R, cz + R)) return false;
    for (let r = 0; r <= R; r++) {
      if (r > 1 && (r - 1) * cs * ((r - 1) * cs) > cp.d2) break;
      for (let k = cz - r; k <= cz + r; k++) {
        if (k < 0 || k >= dims[2]) continue;
        const kz = k === cz - r || k === cz + r;
        for (let j = cy - r; j <= cy + r; j++) {
          if (j < 0 || j >= dims[1]) continue;
          const jy = kz || j === cy - r || j === cy + r;
          for (let i = cx - r; i <= cx + r; i += jy ? 1 : 2 * r) {
            if (i >= 0 && i < dims[0]) {
              const c = i + dims[0] * (j + dims[1] * k);
              for (let a = cnt[c], e = cnt[c + 1]; a < e; a++) closest(list[a], x, y, z);
            }
            if (!jy && r === 0) break;
          }
        }
      }
    }
    return cp.t >= 0;
  }
  // Punto más cercano de un triángulo (Ericson, Real-Time Collision Detection 5.1.5).
  function closest(t, px, py, pz) {
    const A = T[t * 3] * 3, B = T[t * 3 + 1] * 3, C = T[t * 3 + 2] * 3;
    const ax = V[A], ay = V[A + 1], az = V[A + 2];
    const abx = V[B] - ax, aby = V[B + 1] - ay, abz = V[B + 2] - az, acx = V[C] - ax, acy = V[C + 1] - ay, acz = V[C + 2] - az;
    const apx = px - ax, apy = py - ay, apz = pz - az;
    const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
    let u, v, w;
    if (d1 <= 0 && d2 <= 0) { u = 1; v = 0; w = 0; }
    else {
      const bpx = px - V[B], bpy = py - V[B + 1], bpz = pz - V[B + 2];
      const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
      const cpx = px - V[C], cpy = py - V[C + 1], cpz = pz - V[C + 2];
      const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
      const vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
      if (d3 >= 0 && d4 <= d3) { u = 0; v = 1; w = 0; }
      else if (d6 >= 0 && d5 <= d6) { u = 0; v = 0; w = 1; }
      else if (vc <= 0 && d1 >= 0 && d3 <= 0) { const s = d1 / (d1 - d3); u = 1 - s; v = s; w = 0; }
      else if (vb <= 0 && d2 >= 0 && d6 <= 0) { const s = d2 / (d2 - d6); u = 1 - s; v = 0; w = s; }
      else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const s = (d4 - d3) / (d4 - d3 + (d5 - d6)); u = 0; v = 1 - s; w = s; }
      else { const den = 1 / (va + vb + vc); v = vb * den; w = vc * den; u = 1 - v - w; }
    }
    const qx = ax + abx * v + acx * w - px, qy = ay + aby * v + acy * w - py, qz = az + abz * v + acz * w - pz;
    const dd = qx * qx + qy * qy + qz * qz;
    if (dd < cp.d2) { cp.d2 = dd; cp.t = t; cp.b[0] = u; cp.b[1] = v; cp.b[2] = w; }
  }
  // La normal que decide el signo, según si lo más cercano es la cara, una arista o un vértice.
  function pseudoNormal() {
    const t = cp.t, [u, v, w] = cp.b, ids = [T[t * 3], T[t * 3 + 1], T[t * 3 + 2]], e = 1e-9;
    const zero = [u <= e, v <= e, w <= e], nz = zero.filter(Boolean).length;
    if (nz === 2) { const k = zero.indexOf(false); return [VN[ids[k] * 3], VN[ids[k] * 3 + 1], VN[ids[k] * 3 + 2]]; }
    if (nz === 1) { const k = zero.indexOf(true); return EN.get(ekey(ids[(k + 1) % 3], ids[(k + 2) % 3])); }
    return [FN[t * 3], FN[t * 3 + 1], FN[t * 3 + 2]];
  }
  return {
    lo, hi,
    at(x, y, z, far) {
      if (!nearest(x, y, z, far)) return inside(x, y, z) ? -far : far;
      const t = cp.t, [u, v, w] = cp.b, A = T[t * 3] * 3, B = T[t * 3 + 1] * 3, C = T[t * 3 + 2] * 3;
      const n = pseudoNormal(), d = Math.sqrt(cp.d2);
      const qx = V[A] * u + V[B] * v + V[C] * w, qy = V[A + 1] * u + V[B + 1] * v + V[C + 1] * w, qz = V[A + 2] * u + V[B + 2] * v + V[C + 2] * w;
      const s = (x - qx) * n[0] + (y - qy) * n[1] + (z - qz) * n[2];
      return s < 0 ? -d : d;
    },
    // El color de la cara más cercana (sRGB 0-255), para que la pieza no pierda sus colores.
    color: colors && ((x, y, z, far) => {
      if (!nearest(x, y, z, far)) return null;
      const i = Tsrc[cp.t] * 3;
      return [Math.round(colors[i] * 255), Math.round(colors[i + 1] * 255), Math.round(colors[i + 2] * 255), 255];
    }),
  };
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
