import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read=name=>readFile(new URL('../tracker/'+name,import.meta.url),'utf8');
const {Orbit,WebcastFilter}=Function(await read('orbit.js')+'\n'+await read('deck/webcast-filter.js')+';return {Orbit,WebcastFilter}')();
// Independently propagate a known state across the date line. GPS and
// historical flight samples never enter this synthetic sequence.
const origin={lat:15,lon:173,alt:270000};
const movement={horizontal:7330,bearing:63,vz:0};
function sample(t){
 if(!t)return {...origin,t,speed:movement.horizontal};
 const path=Orbit.coast(origin,movement,t);
 assert.equal(path.points.at(-1).dt,t);
 const {lat,lon,alt}=path.points.at(-1);
 return {t,lat,lon,alt,speed:path.endVelocity.speed};
}
const sep=Orbit.separationKm;
const startup=[0,40,80,120,158,160].map(sample);
assert(startup[0].lon>0&&startup.at(-1).lon<0);
const f=WebcastFilter.create();
assert.equal(f.lastTime,null);
assert.equal(f.project(30),null);
for(const q of startup.slice(0,5))assert.equal(f.push(q),null);
const first=f.push(startup[5]);
assert(f.ready&&first);
assert(sep(first,startup[5])<1);
assert.equal(f.lastTime,160);
assert.equal(f.push(startup[5]),null);
assert.equal(f.push(startup[4]),null);
assert.equal(f.project(159),null);
assert.equal(f.project(281),null);
assert.equal(f.project(200,NaN,7370),null);
const q=sample(280);
assert(sep(f.project(q.t,q.alt,q.speed),q)<2);
assert.equal(f.lastTime,160);
assert.deepEqual(f.project(160),first);
// The reported Earth-relative velocity and inertial components must
// describe the same trajectory through the tracker's coast function.
const end=v=>Orbit.coast(first,v,900).points.at(-1);
assert(sep(end(first.velocity),end({...first.velocity,inertial:null}))<1e-6);
assert(sep(end(first.velocity),sample(1060))<5);
assert.equal(f.push({...sample(200),lat:NaN}),null);
assert.equal(f.push({...sample(200),lon:0}),null);
assert.equal(f.lastTime,160);
assert.equal(f.push({...sample(240),speed:8100}),null);
assert(sep(f.push(q),q)<2);
const epoch=f.generation;
for(const t of [300,330,360])assert.equal(f.push({...sample(t),lon:22}),null);
assert(!f.ready&&f.generation>epoch);
assert.equal(f.lastTime,null);
// A dense cluster cannot establish a direction immediately. The filter
// should become well conditioned once the elapsed baseline is long enough.
for(let t=0;t<150;t+=5)assert.equal(f.push(sample(t)),null);
assert(f.push(sample(150)));
for(let t=180;t<=5400;t+=30){
 const row=sample(t);
 const pos=f.push({...row,large:t%90===0,alt:Math.round(row.alt/1000)*1000,
   speed:Math.round(row.speed*3.6)/3.6,lat:row.lat+.09*Math.sin(t/100)});
 assert(pos&&sep(pos,row)<20);
}
assert(f.ready);
assert.equal(f.push({...sample(5400),t:40000}),null);
assert(!f.ready);
f.reset();
assert.equal(f.lastTime,null);
console.log('Webcast orbit filter passed initialization, projection, outlier, velocity, date-line and dense replay checks.');
