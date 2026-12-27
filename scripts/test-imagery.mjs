import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../tracker/deck/globe.js',import.meta.url),'utf8');
const F=Function(source.split('const Globe=')[0]+';return FlightView')();
const part=(from,to)=>source.slice(source.indexOf(from),source.indexOf(to));
const {view,covers,polarUV,mercatorY,tileKey}=Function('FlightView',`
const pi=Math.PI,d=pi/180,V=(x,a,b)=>Math.max(a,Math.min(b,x));
let W=1280,H=650,tilt=0,r=1,X=W/2,Y=H/2,axes,zoom=1,lat=0,lon=0;
${part('let regionTex,','function regionalImage')}
${part('function viewport()','function uploadPhoto')}
${part('function polarUV','function capStrength')}
${part('function inRegion()','function regional()')}
return {tileKey,mercatorY,polarUV,covers,view(la,lo,z,angle=0,h=0){
 lat=la;lon=lo;zoom=z;r=275*z;tilt=angle;axes=FlightView.frame(lat,lon,tilt,h);
 Y=H/2+r*Math.sin(tilt);ground=FlightView.surfaceCenter(axes,r,0,Y-H/2);
 return {a:neededRegion(),eligible:inRegion()};
}}`)(F);
for(const [la,lo] of [[35.68,139.7],[51.5,-.12],[-33.8,151.2],[-53,-71],[0,0],[84,-159],[26,-97],[-17,179.999],[-17,-179.999],[89,12],[-89,5]]){
 for(const z of [1,3,4,6,16,95,1550,84000])for(const angle of [0,.54,1.22]){
  const {a,eligible}=view(la,lo,z,angle,1.2);
  assert.equal(eligible,z>3&&Math.abs(la)<85.051);
  assert(a.w<=10&&a.h<=10&&a.w>0&&a.h>0);
  assert(covers(a,a));
 }
}
assert.equal(tileKey(5,-1,-1),'5/0/31');
assert.equal(tileKey(5,32,32),'5/31/0');
assert.equal(mercatorY(90),0);
assert.equal(mercatorY(-90),1);
assert(covers(view(-17,179.999,50).a,view(-17,-179.999,50).a));
for(const z of [1,-1])assert.deepEqual(polarUV(0,0,z),[.5,.5]);
const d=Math.PI/180,c=Math.cos(80*d),s=Math.sin(80*d);
// Check against the EPSG grid northings at 80 degrees.
for(const [x,y,z,expected] of [[c/Math.SQRT2,-c/Math.SQRT2,s,1085920.30],[c,0,-s,-1089179.46]]){
 const uv=polarUV(x,y,z);
 assert(Math.abs(uv[0]-.5)<1e-8);
 assert(Math.abs((uv[1]-.5)*(z>0?3600000:5600000)-expected)<1);
}
console.log('Worldwide imagery, memory bounds, date line continuity and both polar grids verified.');
// A high-zoom canvas view must iterate the actual polygons, even when
// the polar backdrop is off and the detailed coastline has loaded.
const fallback=Function('FlightView',`
 const r=5000,W=900,H=650,X=450,Y=325,axes=FlightView.frame(26,-97),d=Math.PI/180,pi=Math.PI,zoom=20;
 let ground,projected=0;
 const features=[{bbox:[-98,24,-95,27],geometry:{coordinates:[[[-97,26],[-97,25],[-96,25]]]},properties:{}}],tiles=null;
 const worldPhoto={},capStrength=()=>0,viewport=()=>null,drawWorldPhoto=()=>true,drawPadPhoto=()=>false,credits=()=>{};
 function project(){projected++;return [250,240,true]}
 ${part('function flatFallback(c)','let skyShape=')}
 flatFallback(new Proxy({},{get:()=>()=>{}}));
 return projected;
`)(F);
assert.equal(fallback,3);

// Exercise the same camera heights seen at the launch pad and at T+59 s.
// Each preview must contain every child tile, including the outer margin.
const {order,preview}=Function(part('function previewWindow','async function buildMosaic')+
 ';return {order:tileOrder,preview:previewWindow}')();
for(const [la,lo,z] of [[26,-97.16,90000],[26,-97.16,580],[22,-84,6],[-11,179.995,200]]){
 const a=view(la,lo,z,.93).a;
 const b=preview(a),f=a.n/b.n;
 assert(b.x*f<=a.x&&b.y*f<=a.y&&(b.x+b.w)*f>=a.x+a.w&&(b.y+b.h)*f>=a.y+a.h);
 assert(b.w*b.h<=16);
 const sequence=order(a),distance=k=>Math.hypot(k%a.w+.5+a.x-a.cx,Math.floor(k/a.w)+.5+a.y-a.cy);
 assert.equal(new Set(sequence).size,a.w*a.h);
 assert(sequence.every((k,i)=>!i||distance(k)+1e-8>=distance(sequence[i-1])));
}
assert(view(25.99683,-97.158038,90000,.96).a.z>=18);
const template=await readFile(new URL('../worker/runtime-template.js',import.meta.url),'utf8');
const requests=[];
const worker=Function('fetch',template.replace(/__[A-Z_]+__/g,'null').replace('export default { async fetch(','return { async fetch('))(
 async url=>{requests.push(new URL(url));return new Response('jpeg',{headers:{'Content-Type':'image/jpeg'}})});
for(const path of ['earth-base.jpg','earth-gulf.jpg','starbase-4.jpg']){
 const response=await worker.fetch(new Request('https://test.local/'+path));
 assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/public/);
}
const [earth,gulf,pad]=requests.map(r=>r.searchParams);
const sample=(q,axis)=>Number(q.get('WIDTH'))/axis;
assert(sample(gulf,72)>=7*sample(earth,360));
const [west,south,east,north]=pad.get('bbox').split(',').map(Number);
assert(Math.abs((east+west)/2+97.158038)<1e-8&&Math.abs((north+south)/2-25.99683)<1e-8);
assert((north-south)*111195/parseInt(pad.get('size'))<.5);
console.log('Center-first imagery, preview bounds, cached Gulf and close pad requests verified.');

// The real Esri stripe is opaque, including its higher-detail children.
// Check the crop for each descendant, the date line and adjacent land.
const {tileSources,regionWindow,curvedTrail}=Function(`
const V=(a,b,c)=>Math.min(c,Math.max(b,a)),wrap=x=>((x+540)%360)-180,d=Math.PI/180,pi=Math.PI;
${part('function regionWindow','function regionalImage')}
${part('function tileSources','async function blendGulfWater')}
${part(' function curvedTrail',' function drawFlight')}
return {tileSources,regionWindow,curvedTrail}`)();
for(let z=12;z<=19;z++){
 const n=2**(z-12);
 for(const x of [944*n,945*n,946*n-1])for(const y of [1742*n,1743*n-1]){
  const {z:level,tx,ty,sx,sy,size}=tileSources(z,x,y)[0];
  assert.deepEqual([level,tx,ty],[11,472,871]);
  assert.equal(sx,(x-944*n)*size);assert.equal(sy,(y-1742*n)*size);
  assert.deepEqual(tileSources(z,x+2**z,y),tileSources(z,x,y));
 }
 assert.equal(tileSources(z,943*n,1742*n)[0].z,z);
 assert.equal(tileSources(z,944*n,1741*n)[0].z,z);
}
const footprint={west:(942.56-2.4)/4096,east:(942.56+2.4)/4096,north:1740/4096,south:1742.62/4096};
const coastal=regionWindow(25.962,-97.1483,289057,1906,1034,0,footprint);
assert.equal(coastal.z,13);assert(coastal.w<=13&&coastal.h<=13);
const globeHD=await worker.fetch(new Request('https://test.local/earth-hd.jpg'));
assert.equal(globeHD.status,200);assert.equal(requests.at(-1).searchParams.get('WIDTH'),'4096');

const fixes=JSON.parse(await readFile(new URL('../tracker/data/flight15.json',import.meta.url),'utf8')).rows
 .filter(([met])=>met>=80856&&met<81137).map(([met,alt,lat,lon])=>Object.freeze({met,alt,lat,lon}));
const smooth=curvedTrail(fixes);
assert(smooth.length>fixes.length*6);
for(const a of fixes)assert(smooth.includes(a));
for(let i=1;i<smooth.length;i++){
 const p=smooth[i],j=fixes.findIndex(q=>q.met>=p.met);
 assert(p.met>smooth[i-1].met);
 for(const key of ['lat','lon','alt']){
  const a=fixes[j-1][key],b=fixes[j][key];
  assert(p[key]>=Math.min(a,b)-1e-9&&p[key]<=Math.max(a,b)+1e-9);
 }
}
const first=fixes[0];
for(const change of [{gap:true},{met:first.met+60},{id:'other'},{dual:true}]){
 const b={...fixes[1],...change};assert.deepEqual(curvedTrail([first,b]),[first,b]);
}
const crossing=curvedTrail([{...first,lon:179.9},{...fixes[1],lon:-179.9}]);
assert(crossing.every(p=>Math.abs(p.lon)>179.89));

// Delay one margin tile, then simulate a completely missing center.
const probe=Function('document','regionalImage','uploadPhoto',`
const V=(x,a,b)=>Math.max(a,Math.min(b,x)),inRegion=()=>true,paint=()=>{},neededRegion=()=>inFlight,covers=()=>true;
let dirty=false,interacting=false,gl=null,drawable=false,regionTex,region=null,previous=null,inFlight;
${part('function tileOrder','// An equirectangular backdrop')}
return a=>{inFlight=a;return buildMosaic(a,null,null,a)}`);
const doc={createElement(){return {getContext:()=>({drawImage(){}})}}};
const area={w:5,h:5,x:40,y:60,z:8,n:256,cx:42.5,cy:62.5};
let release,uploads=0;
const delay=new Promise(done=>release=done);
const run=probe(doc,async(z,x,y)=>x===44&&y===64?delay:true,()=>++uploads);
const ready=run({...area});
await new Promise(r=>setTimeout(r,180));
assert.equal(uploads,1);
release(true);await ready;assert.equal(uploads,2);
const fail=probe(doc,async(z,x,y)=>x===40&&y===60?true:null,()=>++uploads);
await assert.rejects(fail({...area}),/Incomplete imagery/);assert.equal(uploads,2);
console.log('Gulf strip, 4K texture, coastal resolution, slow margin, missing core and curved GPS return verified.');
