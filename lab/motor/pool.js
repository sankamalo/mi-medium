// Hasta dos trabajos, incluidas respuestas ya recibidas. El hilo principal
// conserva los índices pendientes para poder terminar una exportación síncrona.
const slots=[];
export const stats={sent:0,used:0,stale:0,errors:0};
let enabled = typeof Worker!=='undefined' && !new URLSearchParams(location.search).has('serial');
function stop(slot) {
  slot.worker?.terminate();
  slot.worker=null;
  slot.job=null;
  enabled=false;
  stats.errors++;
}
function start() {
  const slot={};
  try {
    slot.worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
    slot.worker.onerror=()=>stop(slot);
    slot.worker.onmessageerror=()=>stop(slot);
    slot.worker.onmessage=({data})=>{
      slot.dist=data.dist; slot.rgba=data.rgba;
      if (slot.job?.invalid) {slot.job=null;stats.stale++;}
      else if(slot.job){slot.job.ready=true;slot.job.mesh=data.mesh;}
    };
    slots.push(slot);
    return slot;
  } catch {stop(slot);}
}
export function invalidate(f,i) {
  for(const s of slots) if(s.job?.f===f && (i===undefined || s.job.i===i)) {
    if(s.job.ready) s.job=null;
    else s.job.invalid=true;
  }
}
export const WAIT=Symbol(), SYNC=Symbol();
export function take(f,i,xyz,size,base,finite,canSend) {
  const now=performance.now();
  for(const s of slots) {
    const j=s.job;
    if(!j)continue;
    if(!j.ready && now-j.at>1800){stop(s);continue;}
    if(j.ready && now-j.at>500){s.job=null;continue;}
    if(j.f!==f || j.i!==i || j.invalid)continue;
    if(j.grid!==f.grid || j.chunks!==f.chunks){invalidate(f,i);break;}
    if(j.ready){s.job=null;stats.used++;return j.mesh;}
    if(finite && now-j.at<42)return WAIT;
    invalidate(f,i);
    return SYNC;
  }
  if(!finite || !enabled || !canSend)return SYNC;
  const slot=slots.find(s=>!s.job) || (slots.length<Math.min(2,Math.max(1,(navigator.hardwareConcurrency||4)-2)) && start());
  if(!slot)return SYNC;
  const [x,y,z]=xyz,g=f.grid,{n,h,o}=g;
  const ox=Math.max(0,x-1),oy=Math.max(0,y-1),oz=Math.max(0,z-1);
  const mx=Math.min(n-1,x+size),my=Math.min(n-1,y+size),mz=Math.min(n-1,z+size);
  if(g.regionUniform(ox,oy,oz,mx,my,mz))return null;
  const count=(size+2)**3;
  const dist=slot.dist?.length===count?slot.dist:new Float32Array(count);
  const rgba=slot.rgba?.length===count*4?slot.rgba:new Uint8Array(count*4);
  g.copyRegion(ox,oy,oz,mx-ox+1,my-oy+1,mz-oz+1,dist,rgba);
  slot.job={f,i,grid:g,chunks:f.chunks,at:now};
  try {
    slot.worker.postMessage({n,h,o,x,y,z,size,base,dist,rgba},[dist.buffer,rgba.buffer]);
    stats.sent++;
    return WAIT;
  } catch {stop(slot);return SYNC;}
}
