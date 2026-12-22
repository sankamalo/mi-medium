// Grabar proceso (solo en el espejo del Mac): el vídeo vertical para enseñar cómo se esculpe.
//   Tú, grabado por la cámara, con el barro o el muñeco puesto encima en su sitio (ver camara.js).
//   Si se pide (p.partido), eso va arriba y abajo lo que ves tú dentro de las gafas, sobre un fondo limpio.
// Sin menús ni guías: solo el barro, los mandos y la bola del pincel. Las dos mitades salen de la
// misma pose, ya retrasada para casar con la cámara, así que van siempre a la vez.
import * as THREE from 'three';

const W = 1080, H = 1920, ALTO_CAM = 1130;
export const ASPECTO_CAM = W / ALTO_CAM;

// que: { model, spinner, cursor: [bola y copias], avatar, mandos: [...], menus: [...], guias: [...] }
export function createProceso({ renderer, scene, camera, webcam, que }) {
  const cab = new THREE.PerspectiveCamera(58, W / (H - ALTO_CAM), 0.02, 60); // tus ojos
  const cielo = document.createElement('canvas');
  cielo.width = 4; cielo.height = 256;
  const g = cielo.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  [[0, '#4a6791'], [0.42, '#6f8db4'], [0.5, '#54719b'], [1, '#26364f']].forEach(([a, c]) => gr.addColorStop(a, c));
  g.fillStyle = gr;
  g.fillRect(0, 0, 4, 256);
  const fondo = new THREE.CanvasTexture(cielo);
  fondo.colorSpace = THREE.SRGBColorSpace;

  const p = { on: false, menus: false, partido: false };
  const pos = new THREE.Vector3(), q = new THREE.Quaternion();
  let puesta = false;
  // Desde tus ojos, suavizado: en vídeo los temblores del cuello marean. Y como al esculpir bajas la
  // vista más que la cabeza, el plano se gira hacia tus manos (si no, el barro queda cortado abajo).
  const manos = new THREE.Vector3(), una = new THREE.Vector3(), hacia = new THREE.Matrix4(), qm = new THREE.Quaternion();
  const ARRIBA = new THREE.Vector3(0, 1, 0);
  p.mirar = (d, dt) => {
    if (!d?.head) return;
    pos.fromArray(d.head, 0);
    q.fromArray(d.head, 3);
    const hay = (d.hands || []).filter(Boolean);
    if (hay.length && !p.menus) {
      manos.set(0, 0, 0);
      for (const h of hay) manos.add(una.fromArray(h, 0));
      manos.divideScalar(hay.length);
      qm.setFromRotationMatrix(hacia.lookAt(pos, manos, ARRIBA));
      // Si las manos quedan muy fuera de donde miras (las has bajado a descansar), manda la cabeza.
      const ang = q.angleTo(qm);
      q.slerp(qm, 0.8 * THREE.MathUtils.clamp((1.5 - ang) / 0.5, 0, 1));
    }
    const salto = !puesta || cab.position.distanceTo(pos) > 0.6;
    cab.position.lerp(pos, salto ? 1 : 1 - Math.exp(-dt / 0.14));
    cab.quaternion.slerp(q, salto ? 1 : 1 - Math.exp(-dt / 0.3));
    puesta = true;
  };
  p.reiniciar = () => { puesta = false; };

  // Deja a la vista solo lo que toca en cada mitad y lo devuelve todo como estaba.
  const tocados = [];
  const ver = (o, v) => { if (o && o.visible !== v) { tocados.push([o, o.visible]); o.visible = v; } };
  const limpiar = (abajo) => {
    const menus = abajo && p.menus;
    const te = que.teatro?.on ? que.teatro : null;
    // del teatro: arriba solo el muñeco, en tu mano; abajo también el escenario
    if (te) for (const o of te.g.children) if (o !== te.bl && !o.isLight && !(abajo && (menus || (o.geometry && !o.material.map && o !== te.aro)))) ver(o, false);
    for (const o of scene.children) if (!o.isLight && o !== que.model && o !== que.avatar && o !== te?.g && !(menus && que.menus.includes(o))) ver(o, false);
    for (const o of que.model.children) if (o !== que.spinner && !que.cursor.includes(o) && !(menus && que.guias.includes(o))) ver(o, false);
    for (const o of que.avatar.children) {
      if (que.mandos.includes(o)) { if (!abajo && !webcam.showCtrls) ver(o, false); }
      else if (!(menus && que.menus.includes(o))) ver(o, false);
    }
  };
  const mitad = (y, alto, cam, bg, abajo) => {
    limpiar(abajo);
    scene.background = bg;
    renderer.setViewport(0, y, W, alto);
    renderer.setScissor(0, y, W, alto);
    renderer.render(scene, cam);
    for (const [o, v] of tocados) o.visible = v;
    tocados.length = 0;
  };
  // Entero: solo la cámara. También en la vista Webcam con el teatro: ni escenario, ni carteles, ni el
  // monitor (que desde la cámara se ve por detrás, como un cuadrado negro).
  const entero = () => {
    const antes = scene.background;
    limpiar(false);
    scene.background = webcam.fondo();
    renderer.render(scene, camera);
    for (const [o, v] of tocados) o.visible = v;
    tocados.length = 0;
    scene.background = antes;
    return true;
  };
  // Devuelve false si no le toca dibujar (calibrando se ve el vídeo entero, como siempre).
  p.pintar = () => {
    if (!webcam.active || webcam.calibrating) return false;
    if (!p.on) return que.teatro?.on ? entero() : false;
    if (!p.partido) return entero();
    const antes = scene.background;
    renderer.setScissorTest(true);
    try {
      mitad(H - ALTO_CAM, ALTO_CAM, camera, webcam.fondo(), false);
      mitad(0, H - ALTO_CAM, cab, fondo, true);
    } finally {
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, W, H);
      renderer.setScissor(0, 0, W, H);
      scene.background = antes;
    }
    return true;
  };
  return p;
}
