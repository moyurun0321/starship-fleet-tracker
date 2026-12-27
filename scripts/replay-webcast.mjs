// Offline replay of normalized 1920 x 1080 grayscale Flight 15 frames.
// The clock, gauges and map are read from the frames. Load the GPS archive
// for scoring only after locking the entire flight's estimates and coasts.
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {webcastMapSource} from './webcast-map.mjs';
const base=process.argv[2];
if(!base)throw Error('Supply a folder of normalized grayscale webcast frames');
const read=file=>readFile(new URL('../tracker/'+file,import.meta.url),'utf8');
const [consoleJS,orbit,coast,hud,masks,world,tiles]=await Promise.all([
 read('deck/console.js'),read('orbit.js'),read('deck/coast.js'),read('deck/hud.js'),read('deck/glyphs.json'),
 webcastMapSource(),readFile(new URL('../tracker/deck/coast.gz',import.meta.url))]);
const {W,HUD,Orbit,Cutoff}=Function('finite',[
 'const wrap=x=>(x+540)%360-180',
 consoleJS.slice(consoleJS.indexOf('function advanceTrack('),consoleJS.indexOf('function liveStep(')),
 orbit,coast,hud.replace('__DIGITS__',()=>masks),world,'return {W:WebcastGlobe,HUD,Orbit,Cutoff}'
].join('\n;'))(Number.isFinite);
W.setCoast(JSON.parse(gunzipSync(tiles)).coordinates);
const reader=W.tracker(),locked=[];
const names='p0 a13 p1 p2 a14 a15 p3 p4 a16 a17 p5 p6 a0 p7 a1 a2 a3 a4 a5 a6 p8 a9 a10 a11 g0 g1 g2 g3 g4 g5 g6 g7 g8'.split(' ');
for(const id of names){
 const pixels=await readFile(join(base,id+'.norm')),q=HUD.read(pixels),t=q.seconds;
 const start=performance.now();
 assert(t>0&&(!locked.length||t>locked.at(-1).t));
 assert.equal(q.flight,15);
 q.observedFlight=q.flight;q.phase=Cutoff.phase(t,q.flight===15);
 q.fused={S:{s:q.speed,h:q.alt,ss:'Webcast',hs:'Webcast',dp:q.hasDecimal}};
 q.jumped=!!locked.length&&t-locked.at(-1).t>10;
 if(q.jumped)reader.reset();
 const fix=reader.read(pixels,q),p=reader.track(fix,q,null,null);
 const ms=performance.now()-start;
 const record={id,t,ms,view:fix?.kind||'standard',filtered:!!p?.filtered,raw:fix,current:p};
 if(p?.velocity)for(const dt of [600,1800,5400]){
  if(t+dt>=q.phase.end)continue;
  const path=Orbit.coast(p,p.velocity,dt,3000);
  if(path?.points.at(-1).dt===dt)record[dt]=path.points.at(-1);
 }
 locked.push(record);
}
const ref=Function(await read('deck/attitude.js')+';return recordedShip')();
const gps=JSON.parse(await read('data/flight15.json')).rows.map(([met,alt,lat,lon])=>({met,alt,lat,lon}));
const score=locked.map(r=>{
 const row={id:r.id,t:r.t,ms:+r.ms.toFixed(1),view:r.view,filtered:r.filtered};
 for(const k of ['raw','current',600,1800,5400]){
  const target=ref(gps,r.t+(+k||0),0);
  if(target&&r[k]){
   const d=Math.PI/180,p=r[k];
   row[k]=+(12742*Math.asin(Math.hypot(Math.sin((p.lat-target.lat)*d/2),
    Math.sqrt(Math.cos(p.lat*d)*Math.cos(target.lat*d))*Math.sin((p.lon-target.lon)*d/2)))).toFixed(4);
  }
 }
 return row;
});
const stats=a=>{
 const b=a.filter(Number.isFinite).sort((x,y)=>x-y);
 const qt=q=>{let j=(b.length-1)*q;return b[Math.floor(j)]+(b[Math.ceil(j)]-b[Math.floor(j)])*(j%1)};
 return [b.length,qt(.5).toFixed(3),qt(.9).toFixed(3),b.filter(n=>n<10).length];
};
console.table(score);
for(const start of [6,11]){
 const rows=score.slice(start);
 console.log('After',start,'fixes. Filter used',rows.filter(r=>r.filtered).length,'times. Count, median, p90, below 10 km');
 for(const k of ['raw','current',600,1800,5400])console.log(k,stats(rows.map(r=>r[k])));
}
console.log('Read and fit time (ms), count/median/p90',stats(score.map(r=>r.ms)).slice(0,3));
assert(score.slice(6).every(v=>Number.isFinite(v.current)));
assert(score.slice(11).filter(v=>v.current<10).length>=17);
