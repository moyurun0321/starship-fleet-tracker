import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {webcastMapSource} from './webcast-map.mjs';
const read=file=>readFileSync(new URL('../tracker/'+file,import.meta.url),'utf8');
const shell=read('deck/console.js');
const win={addEventListener(){}},storage={getItem:()=>null};
const {Orbit,WebcastGlobe,ReplayFit,WebcastRecording}=Function('finite','window','sessionStorage',
 [read('orbit.js'),read('deck/attitude.js'),read('deck/coast.js'),
 shell.slice(shell.indexOf('function advanceTrack('),shell.indexOf('function liveStep(')),
 await webcastMapSource(),read('deck/replay-fit.js'),read('deck/webcast-recording.js'),
 'const wrap=x=>(x+540)%360-180;return {Orbit,WebcastGlobe,ReplayFit,WebcastRecording}'].join('\n;'))(
 Number.isFinite,win,storage);
const t0=3000,alt=270000,speed=7260,flight=16;
const lon=t=>(179.6+.0626*(t-t0)+540)%360-180;
const pos=t=>({lat:0,lon:lon(t),score:.93});
const reader=WebcastGlobe.tracker('-video-v3');
function push(t,offset=0){
 const f={s:speed*3.6,h:alt/1000,hs:'Webcast',ss:'Webcast',dp:0};
 const q={seconds:t,observedFlight:flight,phase:{id:'orbit',label:'Orbit',arc:[1576,77727]},
   fields:[{quality:.95},{quality:.98}],fused:{S:f}};
 reader.track({...pos(t),lat:offset},q,null,null);
 return q;
}
// Establish a biased track, then a sustained correction. The initial step
// trips the 0.55 degree test, but agrees with the subsequent observations.
for(let t=t0-220;t<t0;t++)push(t,.65);
const q=push(t0);
assert.equal(q.skipped,'Globe position');
assert.match(q.globeCheck,/Recent track/);
assert.deepEqual(q.heldGlobe,[0,lon(t0)]);
const data=reader.memory.book(flight),held=reader.memory.held(flight);
assert(held.has(t0)&&!data.has(t0));
for(let i=0;i<10;i++)push(t0);
assert.equal(held.size,1);
assert(!reader.earlier(flight,t0+1).some(p=>p.met===t0));
push(t0+1,5);
for(let t=t0+2;t<t0+20;t++)push(t);
assert(!data.has(t0));
for(let t=t0+20;t<=t0+50;t++)push(t);
assert(data.get(t0)?.fix.recovered);
assert.equal(data.get(t0).fix.lon,lon(t0));
assert(!held.has(t0)&&held.has(t0+1)&&!data.has(t0+1));
assert(!reader.memory.book(17).has(t0));
console.log('Direct readings confirmed the initial step without admitting the 5 degree outlier.');
const candidate=[t0,null,null,alt,speed,null,'orbit',null,null,[0,lon(t0)]];
const future=Array.from({length:36},(_,i)=>{
 const t=t0+1+i;return [t,0,lon(t),alt,speed,0,'orbit',0,lon(t)];
});
const confirmed=(rows,flight=16)=>ReplayFit.solve([candidate,...rows],flight).recovered.has(t0);
assert(confirmed(future));
assert(confirmed([...future].reverse(),17));
assert(!confirmed(future.slice(0,18)));
assert(!confirmed(Array(30).fill(future[1])));
assert(!confirmed(future.map(p=>p.slice(0,7))));
assert(!confirmed(future.map(p=>[...p.slice(0,7),0,179.6])));
assert(!confirmed(future.map(p=>[...p.slice(0,7),3,p[8]])));
assert(!confirmed(future.map(p=>[p[0],null,null,alt,speed,null,'orbit',null,null,[0,p[8]]])));
assert(!confirmed(future.map((p,i)=>i===8?[...p.slice(0,6),'powered',0,p[8]]:p),17));
assert(!confirmed([...future,[t0,1,1,alt,speed,0,'orbit',1,1]]));
const points=[candidate,...future].map(([t,lat,lon])=>({t,lat,lon,flight,alt,speed,phase:'orbit'}));
const old=globalThis.fetch;
try{
 globalThis.fetch=async url=>Response.json(url.includes('trajectory=1')?{flight,positions:[candidate,...future]}:
  url.includes('replay=1')?{flight,points}:{flight,first:t0,last:t0+36,readings:37,epoch:1e9});
 const replay=await WebcastRecording.open(16);
 const first=replay.at(t0);
 assert(first.recoveredGlobe&&first.retrospective);
 assert(Math.abs(first.lon-lon(t0))<.01);
 assert.equal(first.received.lon,lon(t0));
 replay.dispose();
}finally{globalThis.fetch=old}
console.log('Replays reconsider held coordinates across the date line without counting projections, holds, phase changes or duplicates.');
// Later direct readings can support a second even when there is no
// direct position at all during the next two minutes.
const later=Array.from({length:72},(_,i)=>{
 const t=t0+140+10*i;
 return [t,0,lon(t),alt,speed,0,'orbit',0,lon(t)];
});
assert(confirmed(later));
assert(!confirmed(later.map(p=>[...p.slice(0,7),0,lon(p[0]+15)])));
assert(!confirmed(later.slice(0,15)));
assert(!confirmed([...later,[t0+110,0,0,alt,speed,0,'powered',0,0]],17));
console.log('Later orbital arc recovered a point across a 140 s blackout and rejected time-shifted or insufficient support.');
