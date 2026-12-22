// Ayudante de guardado: escribe en el almacén de las gafas desde otro núcleo del procesador. Copiar la
// obra entera (decenas de megas) desde el hilo que dibuja daba un parón cada vez que se autoguardaba.
import { idbSetAll } from './store.js';

self.onmessage = async (e) => {
  const { id, pairs, back } = e.data;
  try {
    await idbSetAll(pairs, 'escenaT');
    self.postMessage({ id, ok: true, back }, back ? [back] : []); // la memoria vuelve: aún hay que mandarla al Mac
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err?.message || err), back }, back ? [back] : []);
  }
};
