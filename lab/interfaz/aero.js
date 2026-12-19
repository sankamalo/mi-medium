import {prefs} from './ajustes.js';
export const themes=[['Agua',195],['Rojo',355],['Lima',94],['Mandarina',27],['Lavanda',263],['Rosa',325],['Turquesa',168],['Multicolor',-1]];
export let theme=0;
try {const i=Number(prefs.getItem('aero')); if(Number.isInteger(i)&&themes[i])theme=i;}catch{}
export function hue(i=0){return theme===7?[195,163,91,36,350,312,268,217][Math.abs(Math.floor(i))%8]:themes[theme][1];}
export function changeTheme(i){
  theme=i;
  try{prefs.setItem('aero',String(i));}catch{}
  sync();
}
export function sync(){
  const root=document.documentElement;
  for(let i=0;i<8;i++){
    root?.style?.setProperty('--h'+i,hue(i));
    const b=document.getElementById('aero'+i);
    if(b)b.setAttribute('aria-pressed',String(theme===i));
  }
}
export function tint(h,l,a=1){return 'hsla('+h+',88%,'+l+'%,'+a+')';}
export function gel(g,y,height,h,active=false,dark=false){
  const grad=g.createLinearGradient(0,y,0,y+height);
  const levels=dark?[57,36,28,21,30,44]:active?[99,89,75,61,72,89]:[100,99,96,86,92,99];
  [0,.12,.46,.49,.83,1].forEach((v,i)=>grad.addColorStop(v,tint(h,levels[i])));
  return grad;
}
export function pearl(g,x,y,r,h,opacity=1){
  g.save();g.globalAlpha=opacity;
  const a=g.createRadialGradient(x+r*.16,y+r*.35,0,x,y,r);
  a.addColorStop(0,'#ffffffaa');a.addColorStop(.59,tint(h,79,.65));a.addColorStop(.91,tint(h,44,.87));a.addColorStop(1,'#ffffff');
  g.fillStyle=a;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();
  g.fillStyle='#ffffffed';g.beginPath();g.ellipse(x-r*.27,y-r*.48,r*.44,r*.19,-.45,0,Math.PI*2);g.fill();
  g.restore();
}
export function water(g,w,h,dark){
  const a=g.createLinearGradient(0,w.y,0,w.y+w.h);
  for(const [t,l] of [[0,96],[.35,84],[.78,94],[1,74]])a.addColorStop(t,tint(h,dark?l-69:l,dark?.98:.74));
  g.save();g.clip();g.fillStyle=a;g.fillRect(w.x,w.y,w.w,w.h);
  g.translate(w.x,w.y);
  for(let i=0;i<(dark?0:3);i++){
    g.fillStyle='#ffffff28';g.beginPath();g.moveTo(0,w.h*(.45+i*.08));
    g.bezierCurveTo(w.w*.46,w.h*1.1,w.w*.7,w.h*(.38+i*.12),w.w,w.h*.32);
    g.lineTo(w.w,0);g.lineTo(0,0);g.fill();
  }
  if(w.h>110)for(const [x,y,r] of [[.97,.26,24],[.89,.16,10],[.94,.19,6],[.02,.76,18],[.06,.81,8],[.72,.05,12]])pearl(g,x*w.w,y*w.h,r,h,.44);
  g.restore();g.strokeStyle='#ffffffbd';g.lineWidth=3;g.stroke();
}
