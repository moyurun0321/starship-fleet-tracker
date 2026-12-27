import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL('../tracker/'+f,import.meta.url),'utf8');
const first=78000,last=78150,flight=16,positions=[],points=[];
const wrap=x=>(x+540)%360-180;
for(let i=0;i<=150;i++){
 if(i>=40&&i<48||i>=90&&i<125)continue;
 const t=first+i,lat=i===0?1:Math.sin(i)*.02,lon=wrap(177+.063*i),alt=150000-10*i,speed=7050;
 positions.push([t,lat,lon,alt,speed,0,'entry',lat,lon]);
 points.push({t,lat,lon,alt,speed,flight,phase:'entry',bearing:90,vz:-10,shipKnown:63,shipLit:63,axis:25});
}
const fetch=async url=>({ok:true,json:async()=>url.includes('trajectory=1')?{flight,positions}:
 url.includes('replay=1')?{flight,points:structuredClone(points)}:{flight,first,last,readings:points.length,epoch:1e9}});
const {ReplayFit,WebcastRecording,FlightGraphs}=Function('fetch','const finite=Number.isFinite;'+
 read('orbit.js')+read('deck/replay-fit.js')+read('deck/webcast-recording.js')+read('deck/graphs.js')+
 ';return {ReplayFit,WebcastRecording,FlightGraphs}')(fetch);
const replay=await WebcastRecording.open(16);
assert(!replay.fitUnavailable);
const start=replay.at(first);
assert.equal(start.received.lat,1);
assert(Math.abs(start.lat)<.02,start.lat);
const gap=replay.at(first+47.5);
assert(gap.gapEstimate);
assert(Math.abs(gap.lon)>179.9);
assert.equal(gap.shipLit,undefined);
assert.equal(gap.axis,null);
assert.equal(replay.at(first+100),null);
assert.equal(replay.at(first+12.5).shipLit,63);
assert.equal(replay.trail(last,300,true)[0].lat,1);
assert(!replay.trail(last,300,true).some(p=>p.gapEstimate));
assert(replay.trail(last).some(p=>p.gapEstimate));
assert.equal(replay.at(first).lat,start.lat);
const rows=FlightGraphs.series(replay.rows,'webcastReplay');
assert.equal(rows[0].speed,25380);
assert.equal(rows[1].vertical,-10);
assert.equal(rows[1].accel,0);
assert(rows[1].distance>6&&rows[1].distance<8);
assert.equal(rows.find(p=>p.t===78125).distance,null);
replay.dispose();
const bridge=(t,dt,h)=>ReplayFit.solve([[t,0,0,h,7000,0,'orbit'],[t+dt,0,dt*.06,h,7000,0,'orbit']],16).missing.size;
assert.equal(bridge(5000,60,255000),59);
assert.equal(bridge(5000,91,255000),0);
assert.equal(bridge(77726,4,254000),0);
assert.equal(bridge(81000,8,1000),0);
const globe=read('deck/globe.js');
const camera=Function('wrap',`
const mode='webcastReplay',automatic=true,follow=true,manualScale=1,chase={t:0};
const V=(x,l,h)=>Math.min(h,Math.max(l,x)),viewFor=()=>({angle:0}),baseZoom=()=>1,maxZoom=()=>100,paint=()=>{};
let lon=0,lat=0,focusHeight=0,zoom=1,tilt=0,frameTime=0,dirty=false;
`+globe.slice(globe.indexOf(' function launchFrames()'),globe.indexOf(' let lastNose='))+
 'return {motion:launchFrames(),track(now,p){fly(now,p);return {lat,lon,focusHeight}}}')(wrap);
const packet=ms=>({id:'webcast-replay-16',lat:-5-.01*ms,lon:wrap(176+.018*ms),alt:261000,ascentTime:60000+.3*ms});
let prior;
for(let ms=0;ms<3400;ms+=65){
 camera.motion.add(packet(ms),ms, 'webcastReplay',300,true);
 for(let delta=0;delta<65;delta+=13){
  const now=ms+delta,p=camera.motion.at(now),c=camera.track(now,p);
  assert(Math.abs(wrap(c.lon-p.lon))<1e-9&&Math.abs(c.lat-p.lat)<1e-9);
  assert.equal(c.focusHeight,p.alt);
  if(ms>195)assert(Math.abs(wrap(p.lon-prior.lon)-.018*13)<1e-8);
  prior=p;
 }
}
const seek=packet(20);
camera.motion.add(seek,3500,'webcastReplay',300,true);
assert.equal(camera.motion.at(3500).ascentTime,seek.ascentTime);
console.log('Retrospective correction, bounded gaps, graph units, date line, 300x follow and seek passed.');
