// Surface Nets: un vértice por celda que corta la superficie y un QUAD por
// cada arista de la rejilla que cambia de signo. Resultado: malla de quads.
//
// meshRegion trabaja por trozos (chunks) para re-mallar solo lo que tocas.
// Las aristas pertenecen al chunk de su muestra inferior, así no hay caras duplicadas.
// Cada vértice lleva el id de su celda: así se pueden coser los chunks al exportar.

const CORNER_EDGES = [
  [0, 1], [2, 3], [4, 5], [6, 7], // X
  [0, 2], [1, 3], [4, 6], [5, 7], // Y
  [0, 4], [1, 5], [2, 6], [3, 7], // Z
];

// Mallado rápido: la rejilla va en bloques de 8³ y casi todos están enteros dentro o fuera
// de la plastilina. Solo se miran las celdas de los bloques que pueden tocar la superficie, con
// una copia local de 9³ muestras, y todo se escribe en arrays fijos (sin push).
const B = 8, K = 9, K2 = 81;
const CO9 = [0, 1, K, K + 1, K2, K2 + 1, K2 + K, K2 + K + 1];
const cache = new Float32Array(K * K * K), ccache = new Uint8Array(K * K * K * 4);
let vmap = new Int32Array(0), vstamp = new Uint32Array(0), gen = 0;
let P = new Float32Array(3 * 4096), Nn = new Float32Array(3 * 4096), Cc = new Float32Array(3 * 4096), I = new Int32Array(4096);
let Q = new Uint32Array(4 * 4096);

// Índice del ladrillo (o -1 si cae fuera). Una rejilla parcial lleva sub = [bx0, by0, bz0, ancho].
function bidx(grid, bx, by, bz) {
  const s = grid.sub;
  if (s) {
    bx -= s[0]; by -= s[1]; bz -= s[2];
    const w = s[3];
    return bx < 0 || by < 0 || bz < 0 || bx >= w || by >= w || bz >= w ? -1 : bx + w * (by + w * bz);
  }
  const nb = grid.nb;
  return bx >= nb || by >= nb || bz >= nb ? -1 : bx + nb * (by + nb * bz);
}

function fillCache(grid, bx, by, bz) {
  // Por filas: 8 muestras seguidas del ladrillo y la novena del ladrillo de al lado.
  const { bricks, colors, fill, band } = grid;
  for (let k = 0; k < K; k++) {
    const zb = bz + (k >> 3), lz = (k & 7) << 6;
    for (let j = 0; j < K; j++) {
      const yb = by + (j >> 3), ly = (j & 7) << 3, i = k * K2 + j * K;
      const bi = bidx(grid, bx, yb, zb), ok = bi >= 0, l0 = ly | lz;
      const b = ok ? bricks[bi] : null, c = ok ? colors[bi] : null;
      if (b) cache.set(b.subarray(l0, l0 + 8), i); else cache.fill(ok ? fill[bi] * band : band, i, i + 8);
      if (c) ccache.set(c.subarray(l0 * 4, l0 * 4 + 32), i * 4); else for (let q = 3; q < 32; q += 4) ccache[i * 4 + q] = 0;
      const bi2 = ok ? bidx(grid, bx + 1, yb, zb) : -1, ok2 = bi2 >= 0;
      const b2 = ok2 ? bricks[bi2] : null, c2 = ok2 ? colors[bi2] : null;
      cache[i + 8] = b2 ? b2[l0] : ok2 ? fill[bi2] * band : band;
      const jj = (i + 8) * 4;
      if (c2) { ccache[jj] = c2[l0 * 4]; ccache[jj + 1] = c2[l0 * 4 + 1]; ccache[jj + 2] = c2[l0 * 4 + 2]; ccache[jj + 3] = c2[l0 * 4 + 3]; }
      else ccache[jj + 3] = 0;
    }
  }
}

// ¿Puede haber superficie en las celdas de este bloque? (sus muestras van del bloque al siguiente)
function blockActive(grid, bx, by, bz) {
  const { bricks, fill } = grid;
  let sign = 0;
  for (let dz = 0; dz < 2; dz++) {
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const bi = bidx(grid, bx + dx, by + dy, bz + dz);
        if (bi < 0) continue;
        if (bricks[bi]) return true;
        if (sign === 0) sign = fill[bi]; else if (sign !== fill[bi]) return true;
      }
    }
  }
  return false;
}

// base = color base de la capa [r,g,b] 0-255. Devuelve colores por vértice en sRGB 0-1.
export function meshRegion(grid, c0x, c0y, c0z, S, base = [207, 198, 187]) {
  const { n, h, o: g0 } = grid;
  // Muestras necesarias: celdas [c0-1, c0+S) => muestras [c0-1, c0+S].
  const ox = Math.max(c0x - 1, 0), oy = Math.max(c0y - 1, 0), oz = Math.max(c0z - 1, 0);
  const mx = Math.min(c0x + S, n - 1), my = Math.min(c0y + S, n - 1), mz = Math.min(c0z + S, n - 1);
  if (mx <= ox || my <= oy || mz <= oz) return null;
  if (grid.regionUniform && grid.regionUniform(ox, oy, oz, mx, my, mz)) return null;
  const cx = mx - ox, cy = my - oy, cz = mz - oz, cells = cx * cy * cz;
  if (vmap.length < cells) { vmap = new Int32Array(cells); vstamp = new Uint32Array(cells); gen = 0; }
  if (++gen > 0xfffffff0) { vstamp.fill(0); gen = 1; }
  const hEps = h * 0.05;
  const v = new Float32Array(8);
  let nv = 0, nq = 0;
  const V = (x, y, z) => { const i = (x - ox) + cx * ((y - oy) + cy * (z - oz)); return vstamp[i] === gen ? vmap[i] : -1; };
  const quad = (a, b, c, d, out) => {
    if (nq + 4 > Q.length) { const N2 = new Uint32Array(Q.length * 2); N2.set(Q); Q = N2; }
    if (out) { Q[nq] = a; Q[nq + 1] = b; Q[nq + 2] = c; Q[nq + 3] = d; } else { Q[nq] = a; Q[nq + 1] = d; Q[nq + 2] = c; Q[nq + 3] = b; }
    nq += 4;
  };
  // Las aristas son del trozo de su muestra inferior: así no se repiten caras entre trozos.
  const ex = Math.min(c0x + S, n - 1), ey = Math.min(c0y + S, n - 1), ez = Math.min(c0z + S, n - 1);

  // Bloques en orden z, y, x: las celdas vecinas que pide cada cara (x-1, y-1, z-1) ya están hechas.
  for (let bz = oz >> 3; bz <= (mz - 1) >> 3; bz++)
    for (let by = oy >> 3; by <= (my - 1) >> 3; by++)
      for (let bx = ox >> 3; bx <= (mx - 1) >> 3; bx++) {
        if (!blockActive(grid, bx, by, bz)) continue;
        fillCache(grid, bx, by, bz);
        const X0 = bx * B, Y0 = by * B, Z0 = bz * B;
        const xa = Math.max(ox, X0), xb = Math.min(mx - 1, X0 + 7);
        const ya = Math.max(oy, Y0), yb = Math.min(my - 1, Y0 + 7);
        const za = Math.max(oz, Z0), zb = Math.min(mz - 1, Z0 + 7);
        for (let z = za; z <= zb; z++)
          for (let y = ya; y <= yb; y++)
            for (let x = xa; x <= xb; x++) {
              const i0 = (x - X0) + K * (y - Y0) + K2 * (z - Z0);
              let mask = 0;
              for (let k = 0; k < 8; k++) { const s = cache[i0 + CO9[k]]; v[k] = s; if (s < 0) mask |= 1 << k; }
              if (mask === 0 || mask === 255) continue;
              let ax = 0, ay = 0, az = 0, cnt = 0;
              for (let e = 0; e < 12; e++) {
                const a = CORNER_EDGES[e][0], b = CORNER_EDGES[e][1];
                const va = v[a], vb = v[b];
                if ((va < 0) === (vb < 0)) continue;
                const t = va / (va - vb);
                ax += (a & 1) + ((b & 1) - (a & 1)) * t;
                ay += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
                az += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t;
                cnt++;
              }
              if (nv * 3 + 3 > P.length) {
                const grow = (A) => { const N2 = new A.constructor(A.length * 2); N2.set(A); return N2; };
                P = grow(P); Nn = grow(Nn); Cc = grow(Cc); I = grow(I);
              }
              const j3 = nv * 3;
              P[j3] = g0 + (x + ax / cnt) * h; P[j3 + 1] = g0 + (y + ay / cnt) * h; P[j3 + 2] = g0 + (z + az / cnt) * h;
              const nx = v[1] - v[0] + v[3] - v[2] + v[5] - v[4] + v[7] - v[6];
              const ny = v[2] - v[0] + v[3] - v[1] + v[6] - v[4] + v[7] - v[5];
              const nz = v[4] - v[0] + v[5] - v[1] + v[6] - v[2] + v[7] - v[3];
              const l = Math.hypot(nx, ny, nz) || 1;
              Nn[j3] = nx / l; Nn[j3 + 1] = ny / l; Nn[j3 + 2] = nz / l;
              // Color: mezcla de las 8 esquinas, pesando más las que están pegadas a la superficie.
              let cr = 0, cg = 0, cb = 0, cw = 0;
              for (let k = 0; k < 8; k++) {
                const j = (i0 + CO9[k]) * 4;
                const wgt = 1 / (Math.abs(v[k]) + hEps);
                if (ccache[j + 3]) { cr += ccache[j] * wgt; cg += ccache[j + 1] * wgt; cb += ccache[j + 2] * wgt; }
                else { cr += base[0] * wgt; cg += base[1] * wgt; cb += base[2] * wgt; }
                cw += wgt;
              }
              Cc[j3] = cr / cw / 255; Cc[j3 + 1] = cg / cw / 255; Cc[j3 + 2] = cb / cw / 255;
              I[nv] = x + n * (y + n * z);
              const vi = (x - ox) + cx * ((y - oy) + cy * (z - oz));
              vmap[vi] = nv; vstamp[vi] = gen;
              nv++;
              // Caras de las aristas que salen de la esquina inferior de esta celda.
              if (x < c0x || y < c0y || z < c0z || x >= ex || y >= ey || z >= ez) continue;
              const ins = v[0] < 0;
              if (y > 0 && z > 0 && ins !== v[1] < 0)
                quad(V(x, y - 1, z - 1), V(x, y, z - 1), nv - 1, V(x, y - 1, z), ins);
              if (x > 0 && z > 0 && ins !== v[2] < 0)
                quad(V(x - 1, y, z - 1), V(x - 1, y, z), nv - 1, V(x, y, z - 1), ins);
              if (x > 0 && y > 0 && ins !== v[4] < 0)
                quad(V(x - 1, y - 1, z), V(x, y - 1, z), nv - 1, V(x - 1, y, z), ins);
            }
      }
  if (!nq) return null;
  return listo(nv, nq, S, n);
}

// sRGB en bytes -> lineal en bytes (three.js los normaliza).
const LIN8 = new Uint8Array(256).map((_, i) => {
  const c = i / 255;
  return Math.round(255 * (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
});
// Deja el trozo listo para la tarjeta gráfica, en lo mínimo que ocupa: normales y colores en pocos
// bytes y triángulos de 16 bits. Lo hacen los ayudantes: al hilo que dibuja solo le queda colgarlo.
// normals: Int16 x4 (÷32767) · colors: sRGB 0-255 x3 · lin: lineal 0-255 x4 · ball: [x, y, z, radio]
function listo(nv, nq, S, n) {
  const normals = new Int16Array(nv * 4), colors = new Uint8Array(nv * 3), lin = new Uint8Array(nv * 4);
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0, a = 0, b = 0; i < nv; i++, a += 3, b += 4) {
    normals[b] = Math.round(Nn[a] * 32767); normals[b + 1] = Math.round(Nn[a + 1] * 32767); normals[b + 2] = Math.round(Nn[a + 2] * 32767);
    for (let k = 0; k < 3; k++) { const c = Math.round(Cc[a + k] * 255), v = c < 0 ? 0 : c > 255 ? 255 : c; colors[a + k] = v; lin[b + k] = LIN8[v]; }
    lin[b + 3] = 255;
    const x = P[a], y = P[a + 1], z = P[a + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  const small = nv < 65536, quads = small ? new Uint16Array(nq) : new Uint32Array(nq);
  for (let i = 0; i < nq; i++) quads[i] = Q[i];
  return {
    positions: P.slice(0, nv * 3), normals, colors, lin, ids: I.slice(0, nv), quads, index: quadsToTris(quads), S, n,
    ball: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2],
  };
}

// Lo que necesita un ayudante para mallar un trozo: solo los ladrillos que toca, copiados.
// alloc(Tipo, n): de dónde sacar los arrays grandes (los ayudantes los devuelven y se reutilizan: sin basura).
export function packChunk(grid, c0x, c0y, c0z, S, alloc = (T, k) => new T(k)) {
  const { n, nb, bricks, colors, fill } = grid;
  const c0 = [c0x, c0y, c0z], b0 = [0, 0, 0];
  let w = 1;
  for (let a = 0; a < 3; a++) {
    const lo = Math.max(c0[a] - 1, 0), hi = Math.min(c0[a] + S, n - 1);
    b0[a] = lo >> 3;
    w = Math.max(w, ((hi - 1) >> 3) + 2 - b0[a]);
  }
  const W3 = w * w * w, f = new Int8Array(W3).fill(1), at = new Int32Array(W3).fill(-1), cat = new Int32Array(W3).fill(-1);
  let nd = 0, nc = 0;
  const list = [];
  for (let z = 0; z < w; z++) for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const X = b0[0] + x, Y = b0[1] + y, Z = b0[2] + z, i = x + w * (y + w * z);
    if (X >= nb || Y >= nb || Z >= nb) continue;
    const bi = X + nb * (Y + nb * Z);
    f[i] = fill[bi];
    if (bricks[bi]) { at[i] = nd++; list.push(i, bi); }
    if (colors[bi]) cat[i] = nc++;
  }
  const data = alloc(Float32Array, nd * 512), cdata = alloc(Uint8Array, nc * 2048);
  for (let k = 0; k < list.length; k += 2) data.set(bricks[list[k + 1]], at[list[k]] * 512);
  for (let z = 0; z < w; z++) for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const i = x + w * (y + w * z);
    if (cat[i] < 0) continue;
    const bi = (b0[0] + x) + nb * ((b0[1] + y) + nb * (b0[2] + z));
    cdata.set(colors[bi], cat[i] * 2048);
  }
  return { n, h: grid.h, o: grid.o, band: grid.band, sub: [b0[0], b0[1], b0[2], w], f, at, cat, data, cdata, c: [c0x, c0y, c0z, S] };
}
// Y el ayudante lo vuelve a montar como una rejilla pequeña.
export function unpackChunk(p) {
  const W3 = p.f.length, bricks = new Array(W3).fill(null), colors = new Array(W3).fill(null);
  for (let i = 0; i < W3; i++) {
    if (p.at[i] >= 0) bricks[i] = p.data.subarray(p.at[i] * 512, p.at[i] * 512 + 512);
    if (p.cat[i] >= 0) colors[i] = p.cdata.subarray(p.cat[i] * 2048, p.cat[i] * 2048 + 2048);
  }
  return { n: p.n, h: p.h, o: p.o, band: p.band, sub: p.sub, bricks, colors, fill: p.f };
}

export function quadsToTris(q) {
  const t = new q.constructor((q.length / 4) * 6);
  for (let i = 0, j = 0; i < q.length; i += 4) {
    t[j++] = q[i]; t[j++] = q[i + 1]; t[j++] = q[i + 2];
    t[j++] = q[i]; t[j++] = q[i + 2]; t[j++] = q[i + 3];
  }
  return t;
}

export function quadsToLines(q) {
  const l = new q.constructor((q.length / 4) * 8);
  for (let i = 0, j = 0; i < q.length; i += 4) {
    l[j++] = q[i]; l[j++] = q[i + 1]; l[j++] = q[i + 1]; l[j++] = q[i + 2];
    l[j++] = q[i + 2]; l[j++] = q[i + 3]; l[j++] = q[i + 3]; l[j++] = q[i];
  }
  return l;
}

// Une los chunks en una sola malla, fusionando los vértices repetidos en las fronteras.
// parts: [{ m, off }], n: muestras por lado de la rejilla. Si la rejilla ha crecido después de hacer un
// trozo, sus números son los de antes (m.n) y off es lo que se ha corrido desde entonces. Solo se repiten las celdas de la última fila de cada trozo:
// las demás se copian tal cual, sin buscarlas (en obras grandes, muchísimo más rápido).
export function mergeChunks(parts, n) {
  let mv = 0, mq = 0;
  for (const { m } of parts) { mv += m.ids.length; mq += m.quads.length; }
  const pos = new Float32Array(mv * 3), nor = new Float32Array(mv * 3), col = new Float32Array(mv * 3), quads = new Uint32Array(mq);
  const map = new Map();
  let nv = 0, nq = 0;
  for (const { m, off = 0 } of parts) {
    const { ids, positions, normals, colors, S, n: n0 } = m, last = S - 1, remap = new Uint32Array(ids.length);
    for (let i = 0; i < ids.length; i++) {
      const id0 = ids[i] >>> 0, yz = Math.floor(id0 / n0), z0 = Math.floor(yz / n0), y0 = yz - z0 * n0, x0 = id0 - yz * n0;
      if (x0 % S === last || y0 % S === last || z0 % S === last) {
        const id = x0 + off + n * (y0 + off + n * (z0 + off));
        const g = map.get(id);
        if (g !== undefined) { remap[i] = g; continue; }
        map.set(id, nv);
      }
      const a = nv * 3, b = i * 3, c = i * 4;
      const x = normals[c], y = normals[c + 1], z = normals[c + 2], l = Math.hypot(x, y, z) || 1;
      pos[a] = positions[b]; pos[a + 1] = positions[b + 1]; pos[a + 2] = positions[b + 2];
      nor[a] = x / l; nor[a + 1] = y / l; nor[a + 2] = z / l;
      col[a] = colors[b] / 255; col[a + 1] = colors[b + 1] / 255; col[a + 2] = colors[b + 2] / 255;
      remap[i] = nv++;
    }
    const q = m.quads;
    for (let i = 0; i < q.length; i++) quads[nq++] = remap[q[i]];
  }
  return { positions: pos.slice(0, nv * 3), normals: nor.slice(0, nv * 3), colors: col.slice(0, nv * 3), quads };
}

// sRGB (0-1) -> lineal, para three.js y glTF.
export function srgbToLinear(arr) {
  const out = new Float32Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    const c = arr[i];
    out[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  return out;
}

// OBJ con caras de 4 lados (Blender las importa como quads). Varios objetos = varias capas.
export function toOBJ(objects) {
  const out = ['# La Plastilina'];
  let base = 1;
  for (const { name, mesh: m } of objects) {
    out.push(`o ${name}`);
    const p = m.positions, nr = m.normals, c = m.colors;
    // "v x y z r g b": Blender lo importa como atributo de color.
    for (let i = 0; i < p.length; i += 3) {
      const rgb = c ? ` ${c[i].toFixed(4)} ${c[i + 1].toFixed(4)} ${c[i + 2].toFixed(4)}` : '';
      out.push(`v ${p[i].toFixed(5)} ${p[i + 1].toFixed(5)} ${p[i + 2].toFixed(5)}${rgb}`);
    }
    for (let i = 0; i < nr.length; i += 3) out.push(`vn ${nr[i].toFixed(4)} ${nr[i + 1].toFixed(4)} ${nr[i + 2].toFixed(4)}`);
    const q = m.quads;
    for (let i = 0; i < q.length; i += 4) {
      const a = q[i] + base, b = q[i + 1] + base, c = q[i + 2] + base, d = q[i + 3] + base;
      // Los triángulos van como quads con el último vértice repetido.
      out.push(c === d ? `f ${a}//${a} ${b}//${b} ${c}//${c}` : `f ${a}//${a} ${b}//${b} ${c}//${c} ${d}//${d}`);
    }
    base += p.length / 3;
  }
  return out.join('\n') + '\n';
}

// Lee el OBJ que devuelve el remesh de Blender (v / vn / f con quads o triángulos).
export function parseOBJ(text) {
  const pos = [], quads = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('v ')) {
      const [, x, y, z] = line.trim().split(/\s+/);
      pos.push(+x, +y, +z);
    } else if (line.startsWith('f ')) {
      const f = line.trim().split(/\s+/).slice(1).map((t) => parseInt(t, 10) - 1);
      if (f.length === 4) quads.push(f[0], f[1], f[2], f[3]);
      else if (f.length === 3) quads.push(f[0], f[1], f[2], f[2]);
    }
  }
  return { positions: new Float32Array(pos), quads: new Uint32Array(quads) };
}
