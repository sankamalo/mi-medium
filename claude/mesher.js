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
  return {
    positions: P.slice(0, nv * 3),
    normals: Nn.slice(0, nv * 3),
    colors: Cc.slice(0, nv * 3),
    ids: I.slice(0, nv),
    quads: Q.slice(0, nq),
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

// La versión anterior (más lenta), para comparar en pruebas/bench.html.
let scratch = new Float32Array(0);
let cscratch = new Uint8Array(0);

// base = color base de la capa [r,g,b] 0-255. Devuelve colores por vértice en sRGB 0-1.
export function meshRegionOld(grid, c0x, c0y, c0z, S, base = [207, 198, 187]) {
  const { n, h, o: g0 } = grid;
  // Muestras necesarias: celdas [c0-1, c0+S) => muestras [c0-1, c0+S].
  const ox = Math.max(c0x - 1, 0), oy = Math.max(c0y - 1, 0), oz = Math.max(c0z - 1, 0);
  const mx = Math.min(c0x + S, n - 1), my = Math.min(c0y + S, n - 1), mz = Math.min(c0z + S, n - 1);
  if (mx <= ox || my <= oy || mz <= oz) return null;
  if (grid.regionUniform(ox, oy, oz, mx, my, mz)) return null;
  const sx = mx - ox + 1, sy = my - oy + 1, sz = mz - oz + 1;
  if (scratch.length < sx * sy * sz) {
    scratch = new Float32Array(sx * sy * sz);
    cscratch = new Uint8Array(sx * sy * sz * 4);
  }
  const data = scratch, cdata = cscratch;
  grid.copyRegion(ox, oy, oz, sx, sy, sz, data, cdata);
  const sxy = sx * sy;
  const CO = [0, 1, sx, sx + 1, sxy, sxy + 1, sxy + sx, sxy + sx + 1];

  // Celdas locales: [0, sx-1) etc.
  const cx = sx - 1, cy = sy - 1, cz = sz - 1;
  const vmap = new Int32Array(cx * cy * cz).fill(-1);
  const pos = [], nor = [], ids = [], col = [];
  const hEps = h * 0.05;
  const v = new Float32Array(8);

  for (let z = 0; z < cz; z++)
    for (let y = 0; y < cy; y++)
      for (let x = 0; x < cx; x++) {
        const i0 = x + sx * y + sxy * z;
        v[0] = data[i0]; v[1] = data[i0 + 1];
        v[2] = data[i0 + sx]; v[3] = data[i0 + sx + 1];
        v[4] = data[i0 + sxy]; v[5] = data[i0 + sxy + 1];
        v[6] = data[i0 + sxy + sx]; v[7] = data[i0 + sxy + sx + 1];
        let mask = 0;
        for (let k = 0; k < 8; k++) if (v[k] < 0) mask |= 1 << k;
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
        const gx = x + ox, gy = y + oy, gz = z + oz;
        pos.push(g0 + (gx + ax / cnt) * h, g0 + (gy + ay / cnt) * h, g0 + (gz + az / cnt) * h);
        const nx = v[1] - v[0] + v[3] - v[2] + v[5] - v[4] + v[7] - v[6];
        const ny = v[2] - v[0] + v[3] - v[1] + v[6] - v[4] + v[7] - v[5];
        const nz = v[4] - v[0] + v[5] - v[1] + v[6] - v[2] + v[7] - v[3];
        const l = Math.hypot(nx, ny, nz) || 1;
        nor.push(nx / l, ny / l, nz / l);
        // Color: mezcla de las 8 esquinas, pesando más las que están pegadas a la superficie.
        let cr = 0, cg = 0, cb = 0, cw = 0;
        for (let k = 0; k < 8; k++) {
          const j = (i0 + CO[k]) * 4;
          const wgt = 1 / (Math.abs(v[k]) + hEps);
          if (cdata[j + 3]) { cr += cdata[j] * wgt; cg += cdata[j + 1] * wgt; cb += cdata[j + 2] * wgt; }
          else { cr += base[0] * wgt; cg += base[1] * wgt; cb += base[2] * wgt; }
          cw += wgt;
        }
        col.push(cr / cw / 255, cg / cw / 255, cb / cw / 255);
        ids.push(gx + n * (gy + n * gz));
        vmap[x + cx * (y + cy * z)] = ids.length - 1;
      }

  const V = (x, y, z) => vmap[x - ox + cx * (y - oy + cy * (z - oz))];
  const quads = [];
  const quad = (a, b, c, d, out) => (out ? quads.push(a, b, c, d) : quads.push(a, d, c, b));
  const D = (x, y, z) => data[x - ox + sx * (y - oy) + sxy * (z - oz)];

  const ex = Math.min(c0x + S, n - 1), ey = Math.min(c0y + S, n - 1), ez = Math.min(c0z + S, n - 1);
  for (let z = c0z; z < ez; z++)
    for (let y = c0y; y < ey; y++)
      for (let x = c0x; x < ex; x++) {
        const d0 = D(x, y, z);
        const ins = d0 < 0;
        if (y > 0 && z > 0 && ins !== D(x + 1, y, z) < 0)
          quad(V(x, y - 1, z - 1), V(x, y, z - 1), V(x, y, z), V(x, y - 1, z), ins);
        if (x > 0 && z > 0 && ins !== D(x, y + 1, z) < 0)
          quad(V(x - 1, y, z - 1), V(x - 1, y, z), V(x, y, z), V(x, y, z - 1), ins);
        if (x > 0 && y > 0 && ins !== D(x, y, z + 1) < 0)
          quad(V(x - 1, y - 1, z), V(x, y - 1, z), V(x, y, z), V(x - 1, y, z), ins);
      }

  if (!quads.length) return null;
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    colors: new Float32Array(col),
    ids: Int32Array.from(ids),
    quads: new Uint32Array(quads),
  };
}

export function quadsToTris(q) {
  const t = new Uint32Array((q.length / 4) * 6);
  for (let i = 0, j = 0; i < q.length; i += 4) {
    t[j++] = q[i]; t[j++] = q[i + 1]; t[j++] = q[i + 2];
    t[j++] = q[i]; t[j++] = q[i + 2]; t[j++] = q[i + 3];
  }
  return t;
}

export function quadsToLines(q) {
  const l = new Uint32Array((q.length / 4) * 8);
  for (let i = 0, j = 0; i < q.length; i += 4) {
    l[j++] = q[i]; l[j++] = q[i + 1]; l[j++] = q[i + 1]; l[j++] = q[i + 2];
    l[j++] = q[i + 2]; l[j++] = q[i + 3]; l[j++] = q[i + 3]; l[j++] = q[i];
  }
  return l;
}

// Une los chunks en una sola malla, fusionando los vértices repetidos en las fronteras.
export function mergeChunks(parts) {
  const map = new Map();
  const pos = [], nor = [], col = [], quads = [];
  for (const m of parts) {
    const remap = new Uint32Array(m.ids.length);
    for (let i = 0; i < m.ids.length; i++) {
      let g = map.get(m.ids[i]);
      if (g === undefined) {
        g = pos.length / 3;
        map.set(m.ids[i], g);
        for (let a = 0; a < 3; a++) {
          pos.push(m.positions[i * 3 + a]);
          nor.push(m.normals[i * 3 + a]);
          col.push(m.colors[i * 3 + a]);
        }
      }
      remap[i] = g;
    }
    for (let i = 0; i < m.quads.length; i++) quads.push(remap[m.quads[i]]);
  }
  return {
    positions: new Float32Array(pos), normals: new Float32Array(nor),
    colors: new Float32Array(col), quads: new Uint32Array(quads),
  };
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
