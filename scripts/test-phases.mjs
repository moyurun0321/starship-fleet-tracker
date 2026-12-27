// Drive the production fitter with simulated readings. Archive coordinates
// are the scoring reference, never input to either webcast coast fit.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {webcastMapSource} from './webcast-map.mjs';
const [math,physics,plan,shell,archive]=await Promise.all(
 ['deck/attitude.js','orbit.js','deck/coast.js','deck/console.js','data/flight15.json']
 .map(n=>readFile(new URL('../tracker/'+n,import.meta.url),'utf8')));
const data=new Map(),listeners=[];
const win={addEventListener:(key,fn)=>{if(key==='pagehide')listeners.push(fn)}};
const storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
const helpers=shell.slice(shell.indexOf('function advanceTrack('),shell.indexOf('function liveStep('));
const {Cutoff,WebcastGlobe,recordedShip}=new Function('finite','window','sessionStorage',
 [math,physics,plan,helpers,await webcastMapSource(),'const wrap=x=>(x+540)%360-180;return {Cutoff,WebcastGlobe,recordedShip}'].join('\n;'))(Number.isFinite,win,storage);
const rows=JSON.parse(archive).rows.map(([met,alt,lat,lon])=>({met,alt,lat,lon,gps:met}));
const wrap=x=>(x+540)%360-180;
const at=t=>{const p=recordedShip(rows,t,0);return {...p,lon:wrap(p.lon+3.8)}};
const error=(a,b)=>111*Math.hypot(a.lat-b.lat,wrap(a.lon-b.lon)*Math.cos(b.lat*Math.PI/180));
for(const [flight,bounds] of [[16,[488,1556,1576,77727,77737]],[15,[489,1570,1590,77757,77767]]]){
 const [cut,insert,shutdown,deorbit,off]=bounds;
 const phase=t=>Cutoff.phase(t,flight===15);
 assert.equal(phase(-1),null);
 assert.equal(phase(cut-1).id,'launch');
 assert.deepEqual(phase(cut).arc,[cut,insert]);
 assert.equal(phase(insert).id,'orbit');assert(!phase(insert).arc);
 assert.deepEqual(phase(shutdown).arc,[shutdown,deorbit]);
 assert.equal(phase(deorbit).id,'entry');assert(!phase(deorbit).arc);
 assert.deepEqual(phase(off).arc,[off,Infinity]);
}
let reader=WebcastGlobe.tracker();
function sample(t,visible=true,options={}){
 const p=at(t),id=options.id??16;
 const f={s:Math.round(p.speed*3.6),h:Math.round(p.alt/1000),dp:0,hs:'Webcast',ss:'Webcast',...options.fields};
 const q={seconds:t,flight:id,phase:Cutoff.phase(t,id===15),fused:{S:f},jumped:true,fields:[{},{}],...options.q};
 const fix=visible?{lat:p.lat+.21*Math.sin(t*4.35),lon:wrap(p.lon+.28*Math.cos(t*.76)),score:.91,...options.fix}:null;
 const v=reader.track(fix,q,null,null);
 return {v,q,p};
}
for(let t=490;t<=1190;t+=10)sample(t);
const count=reader.memory.book(16).size;
reader.reset();
const c=sample(1380,false);
assert(c.v.phaseFit&&c.v.projected&&c.q.learning.count===count);assert(error(c.v,c.p)<30);
assert.equal(reader.memory.book(16).size,count,'projection not stored');
assert(!sample(1381,false,{fields:{h:130}}).v);
assert(!sample(1382,false,{fields:{ss:'S42-based estimate'}}).v);
assert(!sample(1383,false,{q:{diversion:'Ship divert'}}).v);
assert(!sample(1556,false).v);
assert(!sample(1576,false).v);
assert(!sample(1580).v.phaseFit);
const earlyCount=reader.memory.book(16).size;
const errors=[],withheld=[];
for(let t=1600;t<=75300;t+=180){
 const {v,p}=sample(t);
 if(t>4500&&v?.phaseFit)errors.push(error(v,p));
 if(t>4500){
  // Withhold the globe at a distinct timestamp. Only its rounded
  // gauges are allowed to validate the fit and supply the height.
  const check=sample(t+60,false);
  if(check.v?.phaseFit)withheld.push(error(check.p,check.v));
 }
}
assert(errors.length>350);
const median=errors.sort((a,b)=>a-b)[Math.floor(errors.length/2)];
assert(median<15);
assert(withheld.length>350);
const gapMedian=withheld.sort((a,b)=>a-b)[Math.floor(withheld.length/2)];
assert(gapMedian<20);
reader.reset();
const before=reader.memory.book(16).size;
const gap=sample(76900,false);
assert(gap.v?.phaseFit&&gap.v.projected);
assert(gap.q.learning.count===before-count);
assert(error(gap.v,gap.p)<35);
assert(Math.abs(wrap(gap.v.velocity.bearing-gap.p.velocity.bearing))<1);
assert.equal(reader.memory.book(16).size,before);
// Late in this recording the actual height eventually departs from
// the fitted trend by over 13 km. Refuse the unobserved position.
assert(!sample(77500,false).v?.phaseFit);
assert(!sample(77727,false).v);assert(!sample(77738,false).v);
assert(!sample(48000,false,{id:15}).v);
const rewatch=sample(5200);
assert(rewatch.v.phaseFit&&rewatch.q.learning.count>350);
assert.equal(reader.memory.book(16).size,before);
assert.equal(reader.memory.book(16).get(5200).fix.lat,rewatch.p.lat+.21*Math.sin(5200*4.35));
assert(!sample(51000,true,{fix:{lat:65,lon:0}}).v?.phaseFit);
assert(!sample(51001,false,{fields:{h:190}}).v?.phaseFit);
for(const save of listeners)save();
reader=WebcastGlobe.tracker();
assert(sample(62000,false).v?.phaseFit,'rebuild a single orbit from this tab');
assert(sample(1043,false).v?.phaseFit,'initial coast must be retained separately');
assert.equal(sample(1043,false).q.learning.count,earlyCount-1);
assert(!sample(1575,false).v);
console.log('Separate coast and orbit fits, burn boundaries, session restore, gauge checks and flight isolation passed.');
console.log('Synthetic noisy orbit median km',median.toFixed(2),'late holdout km',error(gap.p,gap.v).toFixed(2));
console.log('Withheld 60 s positions',withheld.length,'median km',gapMedian.toFixed(2));

// Exercise continuous observations, including the old 25,000-point cutoff.
data.clear();
reader=WebcastGlobe.tracker();
const live=(t,opts={})=>sample(t,true,{...opts,q:{jumped:false,...opts.q}});
for(let t=2600;t<=3050;t++)live(t);
let clean=live(3051);
assert.equal(clean.q.learning.used,452);
assert(clean.v.filtered&&clean.v.filterCount>=6&&clean.v.filterCount<40,'Correlated video frames must not each be a new filter update');
assert(Math.abs(clean.q.inclination-30.5)<.3);
for(const t of [3052,3054,3056,3058]){
 const p=at(t);
 const options=t===3052?{fields:{s:Math.round(p.speed*3.6)+36}}:
  t===3054?{fix:{lat:p.lat+.85,large:true}}:
  t===3056?{q:{fields:[{quality:.5},{}]}}:
  {fields:{h:Math.round(p.alt/1000)+3}};
 const {v,q}=live(t,options);
 assert(q.skipped&&v.projected&&v.velocity);
 assert(!reader.memory.book(16).has(t));
 assert(Math.abs(v.velocity.bearing-clean.v.velocity.bearing)<.2);
 assert(Math.abs(v.speed-clean.v.speed)<1);
 clean=live(t+1);
 assert(clean.v.phaseFit&&clean.v.planeFit&&!clean.q.skipped);
}
// A gauge mismatch can make the phase clock unusable. The course must
// still agree with the independently estimated plane across the archive.
for(let t=3060;t<=29999;t++){
 const p=at(t);
 reader.memory.put(16,t,{alt:p.alt,speed:p.speed,fix:{lat:p.lat,lon:p.lon,score:.94}});
}
const long=live(30000);
assert(long.q.learning.count>27000&&reader.memory.book(16).has(2600));
assert(Math.abs(long.q.inclination-30.5)<.15);
assert(long.v.planeFit&&Math.abs(wrap(long.v.velocity.bearing-at(30000).velocity.bearing))<1);
const fallback=sample(30005,true,{fields:{h:at(30005).alt/1000+16}});
assert(!fallback.v.phaseFit&&fallback.v.planeFit);
assert(Math.abs(wrap(fallback.v.velocity.bearing-at(30005).velocity.bearing))<1);
console.log('Continuous fit, single-frame outliers, long history and independent plane passed.');
// A camera cut with advancing gauges, then a complete HUD outage longer
// than the fit's horizon. Neither may write predictions back to storage.
data.clear();
reader=WebcastGlobe.tracker();
for(let t=5000;t<=5600;t++)live(t);
const initialSize=reader.memory.book(16).size;
for(let t=5601;t<=5720;t++){
 const {q,v}=sample(t,false,{q:{jumped:false}});
 assert(v?.phaseFit&&v.projected&&v.planeFit&&v.age===t-5600);
 assert.equal(q.learning.count,initialSize);
}
assert.equal(reader.memory.book(16).size,initialSize);
const reacquired=live(5721);
assert(reacquired.v.planeFit&&!reacquired.v.age);
assert.equal(reader.memory.book(16).size,initialSize+1);
reader.reset();
assert(!sample(9500,false).v,'Do not extrapolate indefinitely');
const bad=sample(9501,true,{fix:{lat:65,lon:0}});
assert(!bad.v&&!reader.memory.book(16).has(9501));
const resumed=live(9502);
assert(resumed.v?.planeFit&&resumed.v.velocity);
assert(Math.abs(wrap(resumed.v.velocity.bearing-resumed.p.velocity.bearing))<1);
assert.equal(reader.memory.book(16).size,initialSize+2);
assert(reader.memory.book(16).has(5000));
console.log('120 s camera cut and 3780 s HUD gap retain history and reacquire from one fix.');
