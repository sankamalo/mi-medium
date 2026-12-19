// Modo sin internet: guarda la app en las gafas la primera vez y luego la sirve desde ahí.
// Se usa la copia guardada al instante y se actualiza por detrás cuando hay conexión.
// Nombre propio: la versión estable (en la carpeta de arriba) tiene sus copias y no se mezclan.
const CACHE = 'plastilina-claude-v1';
const FILES = [
  './', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png',
  './fbx.js', './vendor/addons/loaders/RGBELoader.js',
  './vendor/hdri/studio_small_09_1k.hdr', './vendor/hdri/venice_sunset_1k.hdr', './vendor/hdri/kloofendal_48d_partly_cloudy_puresky_1k.hdr', './vendor/hdri/forest_slope_1k.hdr',
  './main.js', './ver.html', './texto.js', './formas.js', './iconos/text.svg', './sdf.js', './mesher.js', './mallador.js', './radial.js', './flor.js', './sellos.js', './referencia.js', './panel.js', './live.js', './store.js', './remesh.js', './camara.js', './manos.js', './manosxr.js', './i18n.js', './sonidos.js', './anadir.js', './llamada.js', './hoja.js', './tutorial.js', './pieza.js',
  './vendor/fonts/NotoSansThai.woff2', './vendor/fonts/Kanit-500-latin.woff2', './vendor/fonts/Kanit-500-thai.woff2', './vendor/fonts/Kanit-600-latin.woff2', './vendor/fonts/Kanit-600-thai.woff2', './vendor/fonts/Mali-latin.woff2', './vendor/fonts/Mali-thai.woff2',
  './vendor/three.module.js', './vendor/addons/controls/OrbitControls.js',
  './vendor/addons/exporters/GLTFExporter.js', './vendor/addons/loaders/SVGLoader.js', './vendor/addons/loaders/OBJLoader.js', './vendor/addons/loaders/FBXLoader.js', './vendor/addons/loaders/GLTFLoader.js', './vendor/addons/libs/fflate.module.js', './vendor/addons/curves/NURBSCurve.js', './vendor/addons/curves/NURBSUtils.js', './vendor/addons/utils/BufferGeometryUtils.js',
  './iconos/inflate.svg', './iconos/move.svg', './iconos/paint.svg', './iconos/add.svg', './iconos/remove.svg', './iconos/flatten.svg', './iconos/grab.svg', './iconos/sym.svg', './iconos/shape-sphere.svg', './iconos/shape-cube.svg', './iconos/shape-pyramid.svg',
  './iconos/pinch.svg', './iconos/crease.svg', './iconos/sym-x.svg', './iconos/sym-y.svg', './iconos/sym-z.svg', './iconos/sym-radial.svg',
  './iconos/shape-more.svg', './iconos/sym-lathe.svg', './iconos/tool-palillo.svg', './iconos/tool-cuter.svg', './iconos/tool-cuchara.svg', './iconos/tool-dedo.svg', './iconos/tool-rodillo.svg', './iconos/tool-espatula.svg', './iconos/tex-plain.svg', './iconos/tex-rough.svg', './iconos/tex-dots.svg', './iconos/tex-stripes.svg', './iconos/tex-scales.svg',
];

self.addEventListener('install', (e) => {
  // Sin la caché del navegador: si no, una versión nueva podía guardarse con archivos de la anterior.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('plastilina-claude-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Solo los archivos de la app; el servidor del Mac (/api) siempre en directo.
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const key = url.pathname.endsWith('/') ? './' : e.request;
      const cached = await cache.match(key, { ignoreSearch: true });
      const fresh = fetch(e.request)
        .then((r) => {
          if (r.ok) cache.put(key, r.clone());
          return r;
        })
        .catch(() => cached);
      return cached || fresh;
    }),
  );
});
