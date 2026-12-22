// El compás del espejo. Con mala Wi-Fi los datos de las gafas llegan tarde y a puñados: pintados según
// llegan, van a tirones. Cada uno trae la hora en que pasó (reloj de las gafas); aquí se pasa a la hora
// del Mac y se mide cuánto se retrasa lo peor, para enseñarlo todo con ese retraso y a ritmo parejo.
const MEMORIA = 15000; // ms que se recuerda un retraso

export class Ritmo {
  constructor() { this.min = null; this.tardanzas = []; this.ts = -Infinity; }
  // ts: hora de las gafas (ms). Devuelve cuándo pasó, en el reloj de esta página.
  llega(ts, ahora = performance.now()) {
    if (typeof ts !== 'number') return ahora;
    const dif = ahora - ts;
    // otra sesión de las gafas (su reloj ha vuelto a empezar)
    if (this.min === null || ts < this.ts - 5000 || dif > this.min + 15000) { this.min = dif; this.tardanzas.length = 0; this.ts = ts; }
    // el viaje más rápido es la referencia; se deja subir un pelín por si los relojes no van igual
    else this.min = Math.min(dif, this.min + Math.max(0, ahora - this.ahora) * 0.0005);
    this.ts = Math.max(this.ts, ts);
    this.ahora = ahora;
    const tarde = dif - this.min, T = this.tardanzas, u = T[T.length - 1];
    if (u && ahora - u[0] < 100) u[1] = Math.max(u[1], tarde);
    else T.push([ahora, tarde]);
    while (T[0][0] < ahora - MEMORIA) T.shift();
    return ts + this.min;
  }
  // Lo más que se ha retrasado algo últimamente (ms).
  get tarde() {
    const desde = performance.now() - MEMORIA;
    let m = 0;
    for (const [t, x] of this.tardanzas) if (t > desde && x > m) m = x;
    return m;
  }
}

// Va de un retraso a otro sin saltos: el vídeo corre un poco más lento o más rápido, y no se nota.
export function acercar(actual, meta, dt, soloSubir = false) {
  if (meta > actual) return Math.min(meta, actual + dt * 1000 * 0.5);
  return soloSubir ? actual : Math.max(meta, actual - dt * 1000 * 0.08);
}
