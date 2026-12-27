// Geometry controls for the webcast reader. No archived GPS data required.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {webcastMapSource} from './webcast-map.mjs';
const src=await webcastMapSource();
const W=Function(src+';return WebcastGlobe')();
const geo=JSON.parse(gunzipSync(await readFile(new URL('../tracker/deck/coast.gz',import.meta.url)))).coordinates;
// Generate the positive controls from the same geography but use an
// independent ray/angle construction to place samples on the sphere.
const mask=Function(src.replace('function marker(a,q){','return loadLand();function marker(a,q){')+';return WebcastGlobe')();
const rad=Math.PI/180;
function disk(full,cx,cy,lat,lon,r,k,detail=false){
 const a=new Uint8Array(1920*1080),s=Math.sin(lat*rad),c=Math.cos(lat*rad);
 const d=detail?2:1;
 const pixels=detail?new Uint8Array(3840*2160):a;
 const sea=[154,98,62,41,29,21,15,10,6,3,1],land=[228,200,166,131,104,82,64,48,34,23,14];
 for(let j=Math.floor((cy-r)*d);j<(cy+r)*d;j++)for(let i=Math.floor((cx-r)*d);i<(cx+r)*d;i++){
  const x=(i+.5)/d-.5-cx,y=(j+.5)/d-.5-cy,b=Math.hypot(x,y);
  if(b>r)continue;
  const rho=2*Math.atan(Math.sqrt((1-k)/(1+k))*b/(r+Math.sqrt(r*r-b*b)));
  const u=x*Math.sin(rho)/(b||1),v=-y*Math.sin(rho)/(b||1),w=Math.cos(rho);
  const col=Math.floor(((lon+540+Math.atan2(u,w*c-v*s)/rad)%360)*4);
  const row=Math.floor((Math.asin(v*c+w*s)/rad+90)*4);
  const on=mask[row*1440+col];
  const light=on?land:sea,t=Math.max(0,Math.min(9.99,6+y/10)),l=Math.floor(t);
  pixels[j*1920*d+i]=full?(Math.abs(x)<=2&&Math.abs(y)<15?240:on?67:11):
    b<4?250:Math.abs(b-7.3)<.8?150:light[l]+(t-l)*(light[l+1]-light[l]);
 }
 if(detail){
  for(let j=0;j<1080;j++)for(let i=0;i<1920;i++){
   const p=j*7680+i*2;
   a[j*1920+i]=(pixels[p]+pixels[p+1]+pixels[p+3840]+pixels[p+3841]+2)>>2;
  }
  a.detail={all:{x:0,y:0,width:3840,data:pixels}};
 }
 return a;
}
const q=(id='orbit',x=850)=>({phase:{id},clock:{x,y:989},seconds:6300,alt:255,speed:26400,fields:[{},{}]});
const read=(a,frame=q())=>W.tracker().read(a,frame);
const full=disk(true,959.5,539.5,-29,-66,447,.319);
assert(read(full)?.large);
assert(!read(full)?.kind);
W.setCoast(geo);
for(const detail of [false,true]){
 const p=read(detail?disk(true,959.5,539.5,-29,-66,447,.319,true):full);
 assert.equal(p?.kind,'coastline');
 assert(Math.hypot(p.lat+29,p.lon+66)<.12);
 const a=disk(false,1794,990,-18,132,69,.04,detail);
 const inset=read(a,q('orbit',877)),raw=read(a,q('entry',877));
 assert.equal(inset?.kind,'inset9');assert.equal(inset.samples,9);
 assert(raw&&!raw.kind);
 assert(Math.hypot(inset.lat-raw.lat,inset.lon-raw.lon)<1);
 for(const frame of [q('launch',877),q('coast',877),{...q('orbit',877),alt:65},{...q('orbit',877),phase:{id:'orbit',burn:'Insertion burn'}}]){
  assert.deepEqual(read(a,frame),raw);
 }
}
assert.equal(read(new Uint8Array(1920*1080)),null);
console.log('Orbital reader controls passed at both resolutions, including shifted HUD and burn fallback.');
