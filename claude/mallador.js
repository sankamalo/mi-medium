// Ayudante de mallado: hace la malla de un trozo en otro núcleo del procesador, para que el
// pincel no tenga que esperar. Recibe los ladrillos que toca el trozo y devuelve sus quads.
import { meshRegion, unpackChunk } from './mesher.js';

self.onmessage = (e) => {
  const { id, pack, base } = e.data;
  const g = unpackChunk(pack);
  const [x, y, z, S] = pack.c;
  const m = meshRegion(g, x, y, z, S, base);
  // Los ladrillos que nos prestaron vuelven a casa para reutilizarlos.
  const back = [pack.data.buffer, pack.cdata.buffer];
  if (!m) return self.postMessage({ id, m: null, back }, back);
  self.postMessage({ id, m, back }, [m.positions.buffer, m.normals.buffer, m.colors.buffer, m.lin.buffer, m.ids.buffer, m.quads.buffer, m.index.buffer, ...back]);
};
