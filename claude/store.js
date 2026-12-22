// Almacén local (IndexedDB) de las gafas: autoguardado de la escultura y
// exportaciones pendientes de mandar al Mac. Funciona sin Wi-Fi.

// Esta versión guarda en su propio almacén: la versión estable no se toca nunca. La primera vez
// copia las obras de la estable ('mi-medium') para seguir trabajando con ellas.
const DB = 'plastilina-claude', STABLE = 'mi-medium';
let dbp = null;
function open(name, create) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    let fresh = false;
    req.onupgradeneeded = () => { fresh = true; if (create) req.result.createObjectStore('kv'); else req.transaction.abort(); };
    req.onsuccess = () => resolve({ d: req.result, fresh });
    req.onerror = () => reject(req.error);
  });
}
async function copyStable(d) {
  try {
    // Sin abrirla si no existe: abrirla la crearía vacía y la estable dejaría de funcionar.
    if (!(await indexedDB.databases?.())?.some((x) => x.name === STABLE)) return;
    const { d: s } = await open(STABLE, false);
    if (!s.objectStoreNames.contains('kv')) return s.close();
    const all = await new Promise((resolve, reject) => {
      const t = s.transaction('kv', 'readonly'), st = t.objectStore('kv'), out = [];
      const c = st.openCursor();
      c.onsuccess = () => { const k = c.result; if (k) { out.push([k.key, k.value]); k.continue(); } else resolve(out); };
      t.onerror = () => reject(t.error);
    });
    s.close();
    await new Promise((resolve, reject) => {
      const t = d.transaction('kv', 'readwrite'), st = t.objectStore('kv');
      for (const [k, v] of all) st.put(v, k);
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
    console.info('Obras copiadas de la versión estable:', all.length);
  } catch (e) { console.warn('No se pudieron copiar las obras de la versión estable', e); }
}
function db() {
  if (!dbp) dbp = open(DB, true).then(async ({ d, fresh }) => { if (fresh) await copyStable(d); return d; });
  return dbp;
}

function tx(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction('kv', mode);
    const r = fn(t.objectStore('kv'));
    t.oncomplete = () => resolve(r && r.result);
    t.onerror = () => reject(t.error);
  }));
}

export const idbGet = (key) => tx('readonly', (s) => s.get(key));
export const idbSet = (key, value) => tx('readwrite', (s) => s.put(value, key));
export const idbDel = (key) => tx('readwrite', (s) => s.delete(key));
export const idbKeys = () => tx('readonly', (s) => s.getAllKeys());
// Varias cosas a la vez, todas o ninguna: si se corta a medias, queda entero lo de antes.
// reloj: si lo guardado con esa llave es más nuevo que lo que traemos, no se pisa.
export const idbSetAll = (pairs, reloj = null) => tx('readwrite', (s) => {
  const put = () => { for (const [k, v] of pairs) s.put(v, k); };
  const mine = reloj && pairs.find(([k]) => k === reloj)?.[1];
  if (!mine) return put();
  const r = s.get(reloj);
  r.onsuccess = () => { if (!(r.result > mine)) put(); };
});
