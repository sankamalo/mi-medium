// Cera en 3D: mandos y manos con el mismo grano de cera que el panel (trazos claros en diagonal y
// un poco de ruido), calculado en la tarjeta gráfica sobre la propia pieza: no pesa nada.
const CHUNK_V = 'varying vec3 vCeraPos;\n';
export function crayonize(mat, k = 1) {
  if (mat.userData.cera) return mat;
  mat.userData.cera = true;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.ceraK = { value: k };
    sh.vertexShader = CHUNK_V + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCeraPos = position;');
    sh.fragmentShader = CHUNK_V + 'uniform float ceraK;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 wp = vCeraPos * 900.0;
    float n = fract(sin(dot(floor(wp * 0.35), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float d = dot(wp.xy, vec2(0.6, 0.8)) + wp.z * 0.5;
    float streak = smoothstep(0.6, 1.0, sin(d + n * 6.2831) * 0.5 + 0.5);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.2 + 0.05, streak * 0.55 * ceraK);
    diffuseColor.rgb *= 1.0 - 0.08 * ceraK * n;
  }`);
  };
  mat.customProgramCacheKey = () => 'cera' + k;
  mat.needsUpdate = true;
  return mat;
}
