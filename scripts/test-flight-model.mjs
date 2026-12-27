import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
const local=new URL('./flight-model.js',import.meta.url);
const source=existsSync(local)?local:new URL('../tracker/deck/flight-model.js',import.meta.url);
const model=Function(readFileSync(source,'utf8')+';return FlightModel')();
const gps=JSON.parse(readFileSync(process.argv[2]||new URL('../tracker/data/flight15.json',import.meta.url))).rows;
const rows=gps.map(([met,alt,lat,lon])=>Object.freeze({met,alt,lat,lon}));
Object.freeze(rows);
const pad={lat:28.55,lon:-80.64,alt:55};
const shipTarget={lat:-23.08,lon:179.993,alt:110};
const boosterTarget={lat:28.49,lon:-80.56,alt:90};
const common={pad,shipTarget,boosterTarget,azimuth:76};
const solve=(phase,t,overrides={})=>model.estimate(rows,{...common,phase,t,...overrides});
const D=Math.PI/180,wrap=x=>(x+540)%360-180;
const distance=(p,q)=>12742000*Math.asin(Math.min(1,Math.hypot(Math.sin((p.lat-q.lat)*D/2),
 Math.sqrt(Math.cos(p.lat*D)*Math.cos(q.lat*D))*Math.sin(wrap(p.lon-q.lon)*D/2))));
function verify(r){
 assert(r.point,r.label);
 const p=r.point,v=p.velocity;
 assert([p.lat,p.lon,p.alt,p.speed,p.met,p.uncertaintyKm].every(Number.isFinite));
 assert(Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180);
 assert(p.illustrative&&p.estimated&&v&&p.fit===v);
 assert(!('gps' in p||'caught' in p));
 assert(Math.abs(p.speed-Math.hypot(v.horizontal,v.vz))<1e-6);
 assert.equal(p.uncertaintyKm,r.uncertaintyKm);
 assert(r.uncertaintyKm>0&&/illustrative/i.test(r.label)&&r.envelope===null);
 return p;
}
const defaults=model.timing({phase:'booster'});
assert.deepEqual(defaults,{split:141,boostback:146,boostbackEnd:183,landing:390,cutoff:489});
const start=verify(solve('ascent',0)),split=verify(solve('ascent',141));
assert(distance(start,pad)<.001&&start.speed===0);
assert(distance(split,pad)>50000&&distance(split,pad)<85000);
assert(distance(split,verify(solve('booster',141)))<.01);
const east=verify(solve('ascent',141,{azimuth:90})),north=verify(solve('ascent',141,{azimuth:0}));
assert(east.lon>pad.lon&&north.lat>pad.lat&&Math.abs(north.lon-pad.lon)<1e-5);
assert(distance(east,north)>80000);
assert(distance(split,verify(model.estimate(gps,{...common,phase:'ascent',t:141})))<.01);
assert.equal(solve('ascent',-1).point,null);
assert.equal(solve('ascent',490).point,null);
for(const extra of [{diverted:true},{hold:true},{caught:true},{pad:null},{pad:{lat:91,lon:0}},{alt:-100},
 {alt:350000},{speed:8510},{fix:{met:100,lat:28,lon:-80,alt:25000}}])assert.equal(solve('ascent',100,extra).point,null);
for(const phase of ['ascent','booster','return']){
 const opts={azimuth:null,inclination:45,landing:phase==='return'?850:390};
 const r=solve(phase,180,opts);
 assert(!r.point&&r.envelope&&r.envelope.outerKm>r.envelope.innerKm);
 assert.equal(r.envelope.bearings.length,phase==='return'?0:2);
 assert(distance(r.envelope.center,phase==='return'?shipTarget:pad)<.001);
 const unknown=solve(phase,180,{...opts,inclination:null});
 assert.equal(unknown.envelope.bearings.length,0);
}
assert.equal(solve('ascent',140,{azimuth:null,fix:{...split,met:139}}).point,null,'Never recycle an illustration');
assert.equal(solve('ascent',140,{azimuth:null,fix:{met:99,lat:27,lon:-81}}).point,null,'Stale fixes expire');
assert.equal(solve('ascent',140,{fix:{met:130,lat:4,lon:22}}).point,null,'Reject incompatible recent fixes');
console.log('Known course, inclination ambiguity, hold, diversion and measured fix precedence passed.');

for(const cases of [{}, {split:148,boostback:152,boostbackEnd:194,landing:411,cutoff:500,azimuth:55}]){
 const times=model.timing({...cases,phase:'booster'});
 const previous=verify(solve('ascent',times.split,cases));
 let p=verify(solve('booster',times.split,cases));
 assert(distance(p,previous)<.01);
 let peak=0;
 for(let t=times.split+1;t<=times.landing;t++){
  const next=verify(solve('booster',t,cases));
  assert(distance(next,p)<2500&&Math.abs(next.alt-p.alt)<1500);
  peak=Math.max(peak,next.alt);p=next;
 }
 assert(peak>80000&&peak<110000);
 assert(distance(p,boosterTarget)<.01&&p.alt===boosterTarget.alt&&p.speed===0);
 assert.equal(solve('booster',times.landing+1,cases).point,null);
 assert.equal(solve('booster',times.split-1,cases).point,null);
 const outbound=verify(solve('booster',times.boostback,cases));
 const inbound=verify(solve('booster',times.boostbackEnd,cases));
 assert(Math.abs(wrap(outbound.velocity.bearing-inbound.velocity.bearing))>140);
}
assert.equal(solve('booster',160,{boosterTarget:null}).point,null);
assert.equal(solve('booster',160,{boosterTarget:shipTarget}).point,null);
assert.equal(solve('booster',160,{boostbackEnd:139}).point,null);
assert.equal(solve('booster',160,{landing:NaN}).point,null);
const pose=verify(solve('booster',200));
const anchor={met:200,lat:pose.lat,lon:pose.lon,alt:pose.alt,dual:true};
const learned=verify(solve('booster',204,{azimuth:null,fix:anchor}));
assert(distance(learned,pose)<5000);
console.log('Booster split continuity, boostback, acquired course and separate landing targets passed.');

const approach={landing:4500,heading:125};

for(const t of [3780,3900,4000,4200,4290,4400,4450,4490,4500]){
 const p=verify(solve('return',t,approach));

 if(p.velocity.horizontal>10)assert(Math.abs(wrap(p.velocity.bearing-125))<.1);
 if(t===4500)assert(distance(p,shipTarget)<.001&&p.speed===0);
}
assert.equal(solve('return',3780,{...approach,heading:270}).point.lon<0,true);
assert.equal(solve('return',4501,approach).point,null);
assert.equal(solve('return',3700,approach).point,null);
assert.equal(solve('return',3900,{...approach,shipTarget:null}).point,null);
assert.equal(solve('return',10000,{heading:88}).point,null);
assert.equal(solve('return',10000,{heading:88,alt:68000}).point,null);
const low=verify(solve('return',10000,{heading:88,alt:32000}));
assert.equal(low.alt,32000);assert(low.uncertaintyKm>=3);
assert.equal(solve('return',10000,{alt:30000,azimuth:55}).point,null,'Launch bearing cannot imply approach direction');
console.log('Terminal heading, date line, timing bounds and altitude-only route matching passed.');

// Data plumbing and interpolation checks on the same historical source.
// This is not an independent validation of accuracy on a different flight.
const orig=rows.findLast(p=>p.met<=0);
const target=rows.find(p=>p.met>600&&p.alt<140);
const row=t=>rows.find(p=>p.met===t);
const asc=verify(solve('ascent',149.5,{pad:orig,azimuth:null,fix:row(119.5)}));
assert(distance(asc,row(149.5))<.01);
for(const t of [80826,80856,80886.2,80916.4,80946.6,80976.7,81006.8,81036.8,81066.8,81096.8]){
 const p=row(t),fix=rows[rows.indexOf(p)-1];
 const r=verify(solve('return',t,{shipTarget:target,fix,alt:p.alt}));
 assert(distance(r,p)<.1,'Recorded point reproduction '+t);
}
console.log('Read-only historical GPS row reproduction passed. No cross-flight accuracy claim.');

// Withhold one position at a time. The archive still includes future
// rows, so this checks interpolation only, never live forecast accuracy.
const discrepancies=[];
const cases=rows.filter(p=>p.met>=80820&&p.met<=81100);
for(const p of cases){
 const fix=rows[rows.indexOf(p)-1];
 const q=model.estimate(rows.filter(row=>row!==p),{phase:'return',t:p.met,shipTarget:target,fix,alt:p.alt}).point;
 if(q)discrepancies.push(distance(p,q)/1000);
}
discrepancies.sort((a,b)=>a-b);
assert(discrepancies.length>=9&&discrepancies.at(-1)<4);
console.log('Same-flight interpolation only, km',JSON.stringify({samples:cases.length,positions:discrepancies.length,
 median:+discrepancies[Math.floor(discrepancies.length/2)].toFixed(2),maximum:+discrepancies.at(-1).toFixed(2)}));
