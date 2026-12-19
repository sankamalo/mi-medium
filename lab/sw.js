const files=[
  "../vendor/addons/loaders/RGBELoader.js",
  "../vendor/hdri/studio_small_09_1k.hdr",
  "../vendor/hdri/venice_sunset_1k.hdr",
  "../vendor/hdri/kloofendal_48d_partly_cloudy_puresky_1k.hdr",
  "../vendor/hdri/forest_slope_1k.hdr",
  "../iconos/text.svg",
  "../vendor/fonts/NotoSansThai.woff2",
  "../vendor/fonts/Kanit-500-latin.woff2",
  "../vendor/fonts/Kanit-500-thai.woff2",
  "../vendor/fonts/Kanit-600-latin.woff2",
  "../vendor/fonts/Kanit-600-thai.woff2",
  "../vendor/fonts/Mali-latin.woff2",
  "../vendor/fonts/Mali-thai.woff2",
  "../vendor/three.module.js",
  "../vendor/addons/controls/OrbitControls.js",
  "../vendor/addons/exporters/GLTFExporter.js",
  "../vendor/addons/loaders/SVGLoader.js",
  "../vendor/addons/loaders/OBJLoader.js",
  "../vendor/addons/loaders/FBXLoader.js",
  "../vendor/addons/loaders/GLTFLoader.js",
  "../vendor/addons/libs/fflate.module.js",
  "../vendor/addons/curves/NURBSCurve.js",
  "../vendor/addons/curves/NURBSUtils.js",
  "../vendor/addons/utils/BufferGeometryUtils.js",
  "../iconos/inflate.svg",
  "../iconos/move.svg",
  "../iconos/paint.svg",
  "../iconos/add.svg",
  "../iconos/remove.svg",
  "../iconos/flatten.svg",
  "../iconos/grab.svg",
  "../iconos/sym.svg",
  "../iconos/shape-sphere.svg",
  "../iconos/shape-cube.svg",
  "../iconos/shape-pyramid.svg",
  "../iconos/pinch.svg",
  "../iconos/crease.svg",
  "../iconos/sym-x.svg",
  "../iconos/sym-y.svg",
  "../iconos/sym-z.svg",
  "../iconos/sym-radial.svg",
  "../iconos/shape-more.svg",
  "../iconos/sym-lathe.svg",
  "../iconos/tool-palillo.svg",
  "../iconos/tool-cuter.svg",
  "../iconos/tool-cuchara.svg",
  "../iconos/tool-dedo.svg",
  "../iconos/tool-rodillo.svg",
  "../iconos/tool-espatula.svg",
  "../iconos/tex-plain.svg",
  "../iconos/tex-rough.svg",
  "../iconos/tex-dots.svg",
  "../iconos/tex-stripes.svg",
  "../iconos/tex-scales.svg",
  "./conexion/live.js",
  "./conexion/llamada.js",
  "./conexion/store.js",
  "./index.html",
  "./interfaz/ajustes.js",
  "./interfaz/anadir.js",
  "./interfaz/camara.js",
  "./interfaz/flor.js",
  "./interfaz/hoja.js",
  "./interfaz/i18n.js",
  "./interfaz/icon-192.png",
  "./interfaz/icon-512.png",
  "./interfaz/lab.css",
  "./interfaz/lab.svg",
  "./interfaz/manos.js",
  "./interfaz/manosxr.js",
  "./interfaz/panel.js",
  "./interfaz/aero.js",
  "./interfaz/radial.js",
  "./interfaz/referencia.js",
  "./interfaz/sonidos.js",
  "./interfaz/tutorial.js",
  "./main.js",
  "./manifest.webmanifest",
  "./motor/fbx.js",
  "./motor/formas.js",
  "./motor/mesher.js",
  "./motor/pieza.js",
  "./motor/pool.js",
  "./motor/remesh.js",
  "./motor/sdf.js",
  "./motor/sellos.js",
  "./motor/texto.js",
  "./motor/worker.js"
];
// La edición clásica limpia CacheStorage globalmente. Usamos una BD propia
// para que su actualización no elimine la instalación de Lab.
const db=new Promise((resolve,reject)=>{
  const req=indexedDB.open('plastilina-lab-offline',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('files');
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
});
const paths=new Set(files.map(f=>new URL(f,self.location.href).pathname));
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const results=[];
  for(let i=0;i<files.length;i+=6)await Promise.all(files.slice(i,i+6).map(async f=>{
    const url=new URL(f,self.location.href);
    const res=await fetch(url,{cache:'reload'});
    if(!res.ok)throw Error(f);
    results.push([url.pathname,await res.blob()]);
  }));
  const connection=await db;
  await new Promise((ok,fail)=>{
    const tx=connection.transaction('files','readwrite');
    const store=tx.objectStore('files');
    store.clear();
    for(const [path,blob] of results)store.put(blob,path);
    tx.oncomplete=ok;
    tx.onabort=()=>fail(tx.error);
  });
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
  if(url.pathname===new URL('./',self.location.href).pathname)url.pathname+='index.html';
  if(!paths.has(url.pathname))return;
  event.respondWith((async()=>{
    try {
      const conn=await db;
      const blob=await new Promise((ok,fail)=>{
        const req=conn.transaction('files').objectStore('files').get(url.pathname);
        req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error);
      });
      if(blob)return new Response(blob);
    }catch{}
    return fetch(event.request);
  })());
});
// Lab · mano dominante v1
// Panel integrado, mandos y manos esmaltados
