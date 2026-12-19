import {meshRegion} from './mesher.js';
// Ninguna referencia al estado vivo viaja entre hilos.
self.onmessage = ({data}) => {
  const {n, h, o, x, y, z, size, base, dist, rgba} = data;
  const grid = {n,h,o, regionUniform:()=>false, packed:[dist,rgba]};
  const mesh = meshRegion(grid,x,y,z,size,base);
  const transfers = [dist.buffer,rgba.buffer];
  if (mesh) for (const array of Object.values(mesh)) transfers.push(array.buffer);
  self.postMessage({mesh,dist,rgba},transfers);
};
